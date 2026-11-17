"use client";

import { useCallback, useState } from "react";
import {
  readSelectedElements,
  readSelectedIds,
} from "../lib/excalidraw-selection";

import { useLocale } from "@/lib/i18n";
import { createVideoGeneratorElement } from "../lib/canvas-video-generator";
import { CanvasImageGenPanel } from "./canvas-image-gen-panel";
import { saveTemplateFromSelection } from "./canvas/canvas-templates";

type CanvasAIToolbarProps = {
  accessToken: string;
  excalidrawApi: any;
};

export function CanvasAIToolbar({
  accessToken,
  excalidrawApi,
}: CanvasAIToolbarProps) {
  const { t } = useLocale();
  const [activePanel, setActivePanel] = useState<"image" | null>(null);
  const [templateToast, setTemplateToast] = useState<string | null>(null);

  // Download: selected elements as PNG, or the whole canvas when nothing
  // is selected. This is the "save my work" path for canvas outputs.
  const handleDownload = useCallback(async () => {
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
    const { exportToBlob } = await import("@excalidraw/excalidraw");
    const blob = await exportToBlob({
      elements: selected,
      appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
      files: excalidrawApi.getFiles(),
      mimeType: "image/png",
      exportPadding: 16,
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `look-canvas-${Date.now()}.png`;
    a.click();
    URL.revokeObjectURL(a.href);
    setTemplateToast(
      selectedIds.length
        ? `已下载选中的 ${selected.length} 个元素`
        : "已下载整张画布",
    );
    window.setTimeout(() => setTemplateToast(null), 2400);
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
          onClick={handleDownload}
          className="flex items-center justify-center h-9 w-8 rounded-[10px] text-sm transition-colors cursor-pointer text-foreground/60 hover:bg-muted hover:text-foreground"
          title={t("下载：选中则导出选中元素，未选中导出整张画布 (PNG)")}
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
            <path d="M12 3v12" />
            <path d="m7 11 5 5 5-5" />
            <path d="M4 21h16" />
          </svg>
        </button>
      </div>

      {templateToast && (
        <div className="absolute top-14 right-3 z-[60] rounded-xl border bg-card px-3.5 py-2.5 text-xs shadow-2xl">
          {templateToast}
        </div>
      )}

      {/* Floating panels — anchored below the AI toolbar */}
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
