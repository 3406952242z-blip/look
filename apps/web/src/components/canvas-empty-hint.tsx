"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";

type CanvasEmptyHintProps = {
  excalidrawApi: any;
  onOpenChat: () => void;
};

/**
 * Floating overlay hint shown when the Excalidraw canvas has no visible
 * elements. Pressing the `C` key opens the chat sidebar and focuses the
 * chat input textarea.
 */
export function CanvasEmptyHint({
  excalidrawApi,
  onOpenChat,
}: CanvasEmptyHintProps) {
  const { t } = useLocale();
  const [hasElements, setHasElements] = useState(false);
  const onOpenChatRef = useRef(onOpenChat);
  onOpenChatRef.current = onOpenChat;

  // Poll the Excalidraw API every 500ms to determine if the canvas contains
  // any non-deleted elements.
  useEffect(() => {
    function check() {
      if (!excalidrawApi) {
        setHasElements(false);
        return;
      }
      const elements: any[] = excalidrawApi.getSceneElements?.() ?? [];
      setHasElements(elements.some((el: any) => !el.isDeleted));
    }

    check();
    const id = setInterval(check, 500);
    return () => clearInterval(id);
  }, [excalidrawApi]);

  // Global keydown listener for the `C` shortcut.
  useEffect(() => {
    if (hasElements) return;

    function handleKeyDown(e: KeyboardEvent) {
      // Ignore when the user is typing in an input or textarea.
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // Also ignore if contentEditable
      if ((e.target as HTMLElement)?.isContentEditable) return;

      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        onOpenChatRef.current();

        // The textarea may not be in the DOM yet (sidebar was closed), so
        // retry focus with a short delay.
        requestAnimationFrame(() => {
          const textarea = document.querySelector<HTMLTextAreaElement>(
            "textarea[data-chat-input]",
          );
          if (textarea) {
            textarea.focus();
          } else {
            // Sidebar might animate open; retry once more.
            setTimeout(() => {
              document
                .querySelector<HTMLTextAreaElement>("textarea[data-chat-input]")
                ?.focus();
            }, 100);
          }
        });
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasElements]);

  if (hasElements) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-3">
      {/* TapNow-style hint pill */}
      <div className="flex items-center gap-2 rounded-full border border-border bg-card/80 px-4 py-1.5 text-sm font-medium text-foreground/80 shadow-card backdrop-blur-lg">
        <svg
          aria-hidden="true"
          className="h-[18px] w-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            d="M15 14l4.5-4.5M9 19l-4 2 2-4L16.5 6.5a2.12 2.12 0 0 1 3 3L11 19z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {t("输入想法开始创作，或从下面选一个方向")}
      </div>
      {/* Quick-action chips → dispatched to the tool menu */}
      <div className="pointer-events-auto hidden flex-wrap items-center justify-center gap-2 sm:flex">
        {(
          [
            { action: "image", label: "文生图" },
            { action: "batch", label: "整套出图" },
            { action: "subjects", label: "主体库" },
            { action: "storyboard", label: "动态分镜" },
            { action: "deck", label: "演示稿" },
          ] as const
        ).map((chip) => (
          <button
            key={chip.action}
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("loomic:quick-action", {
                  detail: chip.action,
                }),
              )
            }
            className="rounded-lg border border-border bg-card/80 px-3.5 py-1.5 text-[13px] font-medium text-foreground/90 shadow-card backdrop-blur-lg transition-colors hover:bg-muted hover:border-foreground/25 cursor-pointer"
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
