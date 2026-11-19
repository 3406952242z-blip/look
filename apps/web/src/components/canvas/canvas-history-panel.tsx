"use client";

import { useLocale } from "@/lib/i18n";
import { useMemo } from "react";

import type { CanvasHistory, Snapshot } from "../../lib/canvas-history";

type CanvasHistoryPanelProps = {
  open: boolean;
  onClose: () => void;
  history: CanvasHistory;
  onRestore: (index: number) => void;
};

const timeText = (at: number) => {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
};

/**
 * 版本历史面板。
 *
 * 与「分享面板里的发布版本」不同：那是给甲方看的里程碑快照，要手动点头并写进库；
 * 这里是本地的连续撤销栈，用户改到第 30 步想回到第 12 步时用。
 * 两者不互相替代 —— 甲方只关心你发出去的几版，你自己关心每一步。
 */
export function CanvasHistoryPanel({
  open,
  onClose,
  history,
  onRestore,
}: CanvasHistoryPanelProps) {
  const { t } = useLocale();
  // history 是 ref 里的可变对象，靠外部 tick 触发的重渲染拿到最新 list
  const items = useMemo<Snapshot[]>(
    () => (open ? history.list() : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, history, history.size, history.index],
  );
  const current = history.index;

  if (!open) return null;

  return (
    <aside className="absolute top-3 left-3 z-30 flex max-h-[calc(100%-24px)] w-[248px] flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-xl backdrop-blur">
      <header className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{t("历史记录")}</p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {items.length > 0
              ? t("{n} 步 · 点任意一步跳回去").replace(
                  "{n}",
                  String(items.length),
                )
              : t("还没有记录，改动一下就会出现在这里")}
          </p>
        </div>
        <button
          aria-label={t("关闭")}
          className="ml-2 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
          onClick={onClose}
          type="button"
        >
          <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 16 16">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.4"
            />
          </svg>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-[12px] leading-relaxed text-muted-foreground">
            {t("画布上还没有改动")}
          </p>
        ) : (
          [...items].reverse().map((snapshot, reverseIndex) => {
            const index = items.length - 1 - reverseIndex;
            const isCurrent = index === current;
            return (
              <button
                className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                  isCurrent
                    ? "bg-accent/10 text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
                key={`${snapshot.at}-${index}`}
                onClick={() => onRestore(index)}
                type="button"
              >
                <span
                  className={`size-1.5 shrink-0 rounded-full ${
                    isCurrent ? "bg-accent" : "bg-border"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium">
                    {index === 0 ? t("最初") : snapshot.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {timeText(snapshot.at)} · {snapshot.elements.length} {t("个元素")}
                  </span>
                </span>
                {isCurrent ? (
                  <span className="shrink-0 rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                    {t("当前")}
                  </span>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}