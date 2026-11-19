"use client";

import { useLocale } from "@/lib/i18n";
import { Download, Layers, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type CanvasTemplate,
  exportTemplates,
  importTemplatesFromFile,
  loadTemplates,
  saveTemplates,
} from "../../lib/canvas-template-store";
import {
  readSelectedElements,
  readSelectedIds,
} from "../../lib/excalidraw-selection";
import { tTemplate } from "../../lib/i18n";
import { randomId } from "../../lib/random-id";

export type { CanvasTemplate };
export { exportTemplates, loadTemplates };

export function saveTemplateFromSelection(api: any, name: string): boolean {
  const selection: any[] = readSelectedElements(api);
  if (selection.length === 0) return false;
  const alive = selection.filter((el) => !el?.isDeleted);
  if (alive.length === 0) return false;
  const minX = Math.min(...alive.map((el) => el.x));
  const minY = Math.min(...alive.map((el) => el.y));
  const rawFiles = api.getFiles?.() ?? {};
  const files: Record<string, string> = {};
  const elements = alive.map((el) => {
    const copy = JSON.parse(JSON.stringify(el));
    copy.x = el.x - minX;
    copy.y = el.y - minY;
    if (el.type === "image" && el.fileId && rawFiles[el.fileId]) {
      files[el.fileId] = rawFiles[el.fileId].dataURL;
    }
    return copy;
  });
  const tpl: CanvasTemplate = {
    id: randomId(),
    name: name.trim() || "未命名模板",
    savedAt: Date.now(),
    elements,
    files,
  };
  saveTemplates([tpl, ...loadTemplates()].slice(0, 30));
  return true;
}

/** Drop a template onto the canvas at the given scene position. */
export function applyTemplate(
  api: any,
  tpl: CanvasTemplate,
  at: { x: number; y: number },
) {
  const fileIdMap = new Map<string, string>();
  const newFiles: {
    id: string;
    dataURL: string;
    mimeType: string;
    created: number;
  }[] = [];
  for (const [oldId, dataURL] of Object.entries(tpl.files)) {
    const newId = randomId();
    fileIdMap.set(oldId, newId);
    newFiles.push({
      id: newId,
      dataURL,
      mimeType: "image/png",
      created: Date.now(),
    });
  }
  if (newFiles.length > 0) api.addFiles(newFiles);
  const elements = tpl.elements.map((el) => {
    const copy = JSON.parse(JSON.stringify(el));
    copy.id = randomId();
    copy.x = (copy.x ?? 0) + at.x;
    copy.y = (copy.y ?? 0) + at.y;
    copy.version = 1;
    copy.versionNonce = Math.floor(Math.random() * 2_000_000_000);
    copy.seed = Math.floor(Math.random() * 2_000_000_000);
    copy.isDeleted = false;
    if (copy.fileId && fileIdMap.has(copy.fileId)) {
      copy.fileId = fileIdMap.get(copy.fileId);
    }
    return copy;
  });
  api.updateScene({
    elements: [...api.getSceneElements(), ...elements],
    appState: {
      selectedElementIds: Object.fromEntries(elements.map((e) => [e.id, true])),
    },
    commitToHistory: true,
  });
}

/** Picker panel used inside the quick-add menu. */
export function TemplatePicker({
  excalidrawApi,
  at,
  onApplied,
}: {
  excalidrawApi: any;
  at: { x: number; y: number };
  onApplied: () => void;
}) {
  const { t } = useLocale();
  const [templates, setTemplates] = useState<CanvasTemplate[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setTemplates(loadTemplates()), []);

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    const result = await importTemplatesFromFile(file, randomId);
    if (result.imported > 0) {
      setTemplates(loadTemplates());
      // 拆成两句：i18n 的占位符机制只支持单个 {n}，塞两个数字就翻不了了
      setNote(
        result.skipped > 0
          ? `${tTemplate(`已导入 ${result.imported} 个模板`, t)} · ${tTemplate(`跳过 ${result.skipped} 个重复或无效的`, t)}`
          : tTemplate(`已导入 ${result.imported} 个模板`, t),
      );
    } else if (result.reason === "too-large") {
      setNote(t("模板文件太大，上限 20MB"));
    } else if (result.reason === "not-template") {
      setNote(t("这不是 Look 的模板文件"));
    } else if (result.reason === "bad-json") {
      setNote(t("文件内容不是合法 JSON，可能已损坏"));
    } else {
      setNote(t("没有可导入的新模板"));
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const footer = (
    <div className="mt-1 border-t border-border/60 pt-1">
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Upload className="size-3.5" />
          {t("导入模板")}
        </button>
        {templates.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              exportTemplates(templates);
              setNote(tTemplate(`已导出 ${templates.length} 个模板`, t));
            }}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Download className="size-3.5" />
            {t("导出全部")}
          </button>
        ) : null}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void handleImport(e.target.files?.[0])}
      />
      {note ? (
        <p className="px-3 pb-1 text-center text-[11px] text-muted-foreground">
          {note}
        </p>
      ) : null}
    </div>
  );

  if (templates.length === 0) {
    return (
      <div>
        <p className="px-3 py-4 text-center text-xs text-muted-foreground">
          {t(
            "还没有模板。在画布上选中若干元素，点右上角工具条的「模板」按钮保存。",
          )}
        </p>
        {footer}
      </div>
    );
  }
  return (
    <div>
      <div className="flex max-h-56 flex-col overflow-y-auto">
        {templates.map((tpl) => (
          <div key={tpl.id} className="group flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                applyTemplate(excalidrawApi, tpl, at);
                onApplied();
              }}
              className="flex flex-1 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
            >
              <Layers className="size-4 shrink-0 opacity-60" />
              <span className="truncate">{tpl.name}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {tpl.elements.length} 元素
              </span>
            </button>
            <button
              type="button"
              aria-label={t("导出这个模板")}
              title={t("导出这个模板")}
              onClick={() => {
                exportTemplates([tpl]);
                setNote(`${t("已导出模板")} · ${tpl.name}`);
              }}
              className="rounded-lg p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
            >
              <Download className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={t("删除模板")}
              onClick={() => {
                const next = templates.filter((t2) => t2.id !== tpl.id);
                saveTemplates(next);
                setTemplates(next);
              }}
              className="rounded-lg p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
      {footer}
    </div>
  );
}
