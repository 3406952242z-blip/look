"use client";

import { useLocale } from "@/lib/i18n";
import { Layers, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  readSelectedElements,
  readSelectedIds,
} from "../../lib/excalidraw-selection";
import { randomId } from "../../lib/random-id";

const STORAGE_KEY = "look_canvas_templates";

export interface CanvasTemplate {
  id: string;
  name: string;
  savedAt: number;
  /** Elements with coordinates relative to the saved selection's top-left */
  elements: Record<string, unknown>[];
  /** fileId -> dataURL for every image element in the template */
  files: Record<string, string>;
}

export function loadTemplates(): CanvasTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CanvasTemplate[]) : [];
  } catch {
    return [];
  }
}

function saveTemplates(list: CanvasTemplate[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* quota — self-use edge case */
  }
}

/** Snapshot the current selection as a reusable template. */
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
  useEffect(() => setTemplates(loadTemplates()), []);

  if (templates.length === 0) {
    return (
      <p className="px-3 py-4 text-center text-xs text-muted-foreground">
        {t(
          "还没有模板。在画布上选中若干元素，点右上角工具条的「模板」按钮保存。",
        )}
      </p>
    );
  }
  return (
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
            <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
              {tpl.elements.length} 元素
            </span>
          </button>
          <button
            type="button"
            aria-label={t("删除模板")}
            onClick={() => {
              const next = templates.filter((t) => t.id !== tpl.id);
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
  );
}
