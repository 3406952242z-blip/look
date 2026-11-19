"use client";

import { useCallback, useState } from "react";
import {
  readSelectedElements,
  readSelectedIds,
} from "../lib/excalidraw-selection";

import { useLocale } from "@/lib/i18n";
import { createVideoGeneratorElement } from "../lib/canvas-video-generator";
import { CanvasAiActionsPanel } from "./canvas-ai-actions-panel";
import { CanvasImageGenPanel } from "./canvas-image-gen-panel";
import { saveTemplateFromSelection } from "./canvas/canvas-templates";

export type ExportFormat = "png" | "jpg" | "svg";

type CanvasAIToolbarProps = {
  accessToken: string;
  excalidrawApi: any;
};

export function CanvasAIToolbar({
  accessToken,
  excalidrawApi,
}: CanvasAIToolbarProps) {
  const { t } = useLocale();
  const [activePanel, setActivePanel] = useState<"image" | "actions" | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [templateToast, setTemplateToast] = useState<string | null>(null);

  // Download: selected elements as PNG, or the whole canvas when nothing
  // is selected. This is the "save my work" path for canvas outputs.
  const handleExport = useCallback(async (format: ExportFormat, withBackground: boolean, scale = 2) => {
    if (!excalidrawApi) return;
    const all = excalidrawApi.getSceneElements();
    if (!all.length) {
      setTemplateToast("画布是空的，没有可下载的内容");
      window.setTimeout(() => setTemplateToast(null), 2400);
      return;
    }
    const selectedIds = readSelectedIds(excalidrawApi);
    const selected = selectedIds.length
      ? all.filter((el: any) => selectedIds.includes(el.id))
      : all;
    // 导出曾经失败得完全无声：点了没反应，用户以为按钮坏了。现在先给「导出中」，
    // 失败把真实原因写在画面上，成功才报成功。
    setTemplateToast("正在导出…");
    try {
      // 白板模块只能在浏览器里动态引入：静态引入会进 SSR 预渲染包，构建期就报
      // "window is not defined"。但动态引入也要有超时兜底，不能点完永远转圈。
      const { exportToBlob, exportToSvg } = await Promise.race([
        import("@excalidraw/excalidraw"),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error("导出组件加载超时")), 8000),
        ),
      ]);
      // 刷新后图片元素的 dataURL 是本地网关的签名 URL（不是 data:），
      // 直接丢给 exportToBlob 会卡在读图那一步 —— 用户看到的就是「点下载没反应」。
      // 导出前统一抓一次字节转成真正的 data URL，再让白板自己合成。
      const rawFiles = excalidrawApi.getFiles() ?? {};
      const files: Record<string, any> = {};
      let skipped = 0;
      // 单张图读不出来就跳过它，不能让整次导出陪葬：网络/代理卡一下，
      // 用户要的是「先给我一张图」，不是永远转圈。
      const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("图片读取超时")), ms),
          ),
        ]);
      await Promise.all(
        Object.entries(rawFiles).map(async ([id, file]: [string, any]) => {
          const src = String(file?.dataURL ?? "");
          if (!src || src.startsWith("data:")) {
            files[id] = file;
            return;
          }
          try {
            const response = await withTimeout(fetch(src), 8000);
            if (!response.ok) throw new Error(`素材读取失败 ${response.status}`);
            const buf = await withTimeout(response.blob(), 8000);
            const dataURL = await withTimeout(
              new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error("素材转换失败"));
                reader.readAsDataURL(buf);
              }),
              8000,
            );
            files[id] = { ...file, dataURL };
          } catch (err) {
            console.warn("[export] 跳过读取失败的素材:", err);
            skipped += 1;
          }
        }),
      );
      // SVG 是矢量，倍率对它无意义；PNG/JPG 走位图，倍率决定清晰度。
      const appState = {
        exportBackground: withBackground,
        viewBackgroundColor: withBackground ? "#ffffff" : "transparent",
      };
      let blob: Blob;
      if (format === "svg") {
        const svg = await Promise.race([
          exportToSvg({ elements: selected, appState, files, exportPadding: 16 }),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("导出超时，请重试")), 20000),
          ),
        ]);
        const markup = new XMLSerializer().serializeToString(svg);
        blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
      } else {
        blob = await Promise.race([
          exportToBlob({
            elements: selected,
            appState,
            files,
            mimeType: format === "jpg" ? "image/jpeg" : "image/png",
            ...(format === "jpg" ? { quality: 0.92 } : {}),
            exportPadding: 16,
            ...(scale > 1 ? { getDimensions: (w: number, h: number) => ({ width: w * scale, height: h * scale, scale }) } : {}),
          }),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("导出超时，请重试")), 25000),
          ),
        ]);
      }
      const stamp = new Date();
      // 精确到秒：只到分钟的话，同一分钟内导两次同名文件会被浏览器静默覆盖，
      // 用户以为导出了两份，实际只剩一份。
      const pad = (n: number) => String(n).padStart(2, "0");
      const name = `look-${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      const sizeText = blob.size > 1024 * 1024
        ? `${(blob.size / 1024 / 1024).toFixed(1)}MB`
        : `${Math.max(1, Math.round(blob.size / 1024))}KB`;
      setTemplateToast(
        `${format.toUpperCase()} 已下载（${sizeText}）${selectedIds.length ? ` · 选中的 ${selected.length} 个元素` : " · 整张画布"}${skipped ? ` · ${skipped} 张图读取失败已略过` : ""}`,
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error("[export] failed:", err);
      setTemplateToast(`导出失败：${reason || "未知原因"}`);
    }
    window.setTimeout(() => setTemplateToast(null), 4000);
  }, [excalidrawApi]);

  const handleCreateVideoGenerator = useCallback(() => {
    if (!excalidrawApi) return;
    const videoId = createVideoGeneratorElement(excalidrawApi, {
      aspectRatio: "16:9",
    });
    excalidrawApi.updateScene({
      appState: { selectedElementIds: { [videoId]: true } },
    });
    setActivePanel(null);
  }, [excalidrawApi]);

  const showToast = useCallback((text: string) => {
    setTemplateToast(text);
    window.setTimeout(() => setTemplateToast(null), 2400);
  }, []);

  const handleSaveTemplate = useCallback(() => {
    if (!excalidrawApi) return;
    const selectionCount = readSelectedIds(excalidrawApi).length;
    if (selectionCount === 0) {
      showToast("请先选中要存为模板的元素");
      return;
    }
    const name = window.prompt(`为选中的 ${selectionCount} 个元素命名模板：`);
    if (name === null) return;
    const ok = saveTemplateFromSelection(excalidrawApi, name);
    if (ok) showToast(`模板「${name.trim() || "未命名模板"}」已保存`);
  }, [excalidrawApi, showToast]);

  return (
    <>
      {/* AI toolbar buttons — top-right, below the nav bar */}
      <div className="absolute top-3 right-3 z-20 flex gap-0.5 rounded-xl p-1 bg-card/75 backdrop-blur-lg border border-border shadow-card">
        <button
          type="button"
          onClick={() =>
            setActivePanel(activePanel === "actions" ? null : "actions")
          }
          className={`flex items-center justify-center h-9 w-8 rounded-[10px] transition-colors cursor-pointer ${
            activePanel === "actions"
              ? "bg-brand-soft text-foreground"
              : "text-foreground/60 hover:bg-muted hover:text-foreground"
          }`}
          title="AI Actions"
        >
          <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none">
            <path
              fill="currentColor"
              d="M12 2.5a1 1 0 0 1 .953.696l1.09 3.28a3 3 0 0 0 1.48 1.48l3.28 1.09a1 1 0 0 1 0 1.908l-3.28 1.09a3 3 0 0 0-1.48 1.48l-1.09 3.28a1 1 0 0 1-1.906 0l-1.09-3.28a3 3 0 0 0-1.48-1.48l-3.28-1.09a1 1 0 0 1 0-1.908l3.28-1.09a3 3 0 0 0 1.48-1.48l1.09-3.28A1 1 0 0 1 12 2.5m7 12.5a.75.75 0 0 1 .72.54l.42 1.32a1.5 1.5 0 0 0 .98.98l1.32.42a.75.75 0 0 1 0 1.44l-1.32.42a1.5 1.5 0 0 0-.98.98l-.42 1.32a.75.75 0 0 1-1.44 0l-.42-1.32a1.5 1.5 0 0 0-.98-.98l-1.32-.42a.75.75 0 0 1 0-1.44l1.32-.42a1.5 1.5 0 0 0 .98-.98l.42-1.32A.75.75 0 0 1 19 15"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={() =>
            setActivePanel(activePanel === "image" ? null : "image")
          }
          className={`flex items-center justify-center h-9 w-8 rounded-[10px] text-sm transition-colors cursor-pointer ${
            activePanel === "image"
              ? "bg-accent text-accent-foreground"
              : "text-foreground/60 hover:bg-muted hover:text-foreground"
          }`}
          title="AI Image"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              fill="currentColor"
              fillOpacity="0.9"
              d="M11.75 3a.75.75 0 0 1 0 1.5h-5A2.25 2.25 0 0 0 4.5 6.75v7.513l2.28-2.145a1.75 1.75 0 0 1 2.437.037L12 14.94l.763-.762a1.75 1.75 0 0 1 2.474 0l4.041 4.04c.14-.293.222-.62.222-.967v-5a.75.75 0 0 1 1.5 0v5A3.75 3.75 0 0 1 17.25 21H6.75A3.75 3.75 0 0 1 3 17.25V6.75A3.75 3.75 0 0 1 6.75 3zM8.155 13.216a.25.25 0 0 0-.347-.005L4.5 16.323v.927a2.25 2.25 0 0 0 2.25 2.25h10.5c.347 0 .674-.081.968-.222l-4.041-4.04a.25.25 0 0 0-.315-.033l-.039.032-1.293 1.293a.75.75 0 0 1-1.06 0zM18 2c.241 0 .457.148.544.373l.696 1.813a1 1 0 0 0 .575.574l1.812.696a.583.583 0 0 1 0 1.088l-1.812.696a1 1 0 0 0-.575.574l-.696 1.813a.583.583 0 0 1-1.088 0l-.696-1.813a1 1 0 0 0-.575-.574l-1.812-.696a.583.583 0 0 1 0-1.088l1.813-.696a1 1 0 0 0 .574-.574l.696-1.813A.58.58 0 0 1 18 2"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={handleCreateVideoGenerator}
          className="flex items-center justify-center h-9 w-8 rounded-[10px] text-sm transition-colors cursor-pointer text-foreground/60 hover:bg-muted hover:text-foreground"
          title="AI Video"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              fill="currentColor"
              fillOpacity="0.9"
              d="M11.977 3a.75.75 0 0 1 0 1.5h-5a2.25 2.25 0 0 0-2.25 2.25v10.5a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-5a.75.75 0 0 1 1.5 0v5a3.75 3.75 0 0 1-3.75 3.75h-10.5a3.75 3.75 0 0 1-3.75-3.75V6.75A3.75 3.75 0 0 1 6.977 3zm-1.558 5.827a.75.75 0 0 1 .788.078l3.25 2.5a.75.75 0 0 1 0 1.19l-3.25 2.5A.75.75 0 0 1 10 14.5v-5l.008-.105a.75.75 0 0 1 .41-.568M18.227 2c.24 0 .457.148.543.373l.698 1.813a1 1 0 0 0 .574.574l1.811.696a.583.583 0 0 1 0 1.088l-1.811.696a1 1 0 0 0-.574.574l-.698 1.813a.583.583 0 0 1-1.086 0l-.698-1.813a1 1 0 0 0-.574-.574l-1.811-.696a.584.584 0 0 1 0-1.088l1.811-.696a1 1 0 0 0 .574-.574l.698-1.813A.58.58 0 0 1 18.227 2"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={handleSaveTemplate}
          className="flex items-center justify-center h-9 w-8 rounded-[10px] text-sm transition-colors cursor-pointer text-foreground/60 hover:bg-muted hover:text-foreground"
          title={t("把选中元素存为模板")}
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => setExportMenuOpen((v) => !v)}
          className={`flex items-center justify-center h-9 w-8 rounded-[10px] text-sm transition-colors cursor-pointer hover:bg-muted hover:text-foreground ${exportMenuOpen ? "bg-muted text-foreground" : "text-foreground/60"}`}
          title={t("导出：选中则导出选中元素，未选中导出整张画布")}
        >
          {exporting ? (
            <svg aria-hidden="true" className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.2" />
              <path d="M20 12a8 8 0 0 0-8-8" stroke="currentColor" strokeLinecap="round" strokeWidth="2.2" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v12" />
              <path d="m7 11 5 5 5-5" />
              <path d="M4 21h16" />
            </svg>
          )}
        </button>
      </div>

      {exportMenuOpen && (
        <div className="absolute top-14 right-3 z-[60] w-[228px] overflow-hidden rounded-2xl border bg-card p-1.5 shadow-2xl">
          <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
            {t("导出格式")}
          </p>
          {[
            { f: "png" as const, bg: false, label: t("PNG · 透明底"), hint: t("2× 高清，可直接叠图") },
            { f: "png" as const, bg: true, label: t("PNG · 白底"), hint: t("2× 高清") },
            { f: "jpg" as const, bg: true, label: t("JPG · 白底"), hint: t("2× 高清，体积小，发客户") },
            { f: "svg" as const, bg: false, label: t("SVG · 矢量"), hint: t("可再编辑，打印级") },
          ].map((item) => (
            <button
              key={`${item.f}-${item.bg}`}
              type="button"
              disabled={exporting !== null}
              onClick={async () => {
                setExportMenuOpen(false);
                setExporting(item.label);
                await handleExport(item.f, item.bg, 2);
                setExporting(null);
              }}
              className="flex w-full flex-col items-start gap-0.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-muted disabled:opacity-50"
            >
              <span className="text-[13px] font-medium">{item.label}</span>
              <span className="text-[11px] text-muted-foreground">{item.hint}</span>
            </button>
          ))}
        </div>
      )}

      {templateToast && (
        <div className="absolute top-14 right-3 z-[60] rounded-xl border bg-card px-3.5 py-2.5 text-xs shadow-2xl">
          {templateToast}
        </div>
      )}

      {/* Floating panels — anchored below the AI toolbar */}
      {activePanel === "actions" && (
        <CanvasAiActionsPanel
          excalidrawApi={excalidrawApi}
          accessToken={accessToken}
          onClose={() => setActivePanel(null)}
        />
      )}
      {activePanel === "image" && (
        <div className="absolute top-14 right-3 z-50">
          <CanvasImageGenPanel
            accessToken={accessToken}
            excalidrawApi={excalidrawApi}
            onClose={() => setActivePanel(null)}
          />
        </div>
      )}
    </>
  );
}
