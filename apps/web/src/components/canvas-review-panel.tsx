"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";

import {
  type ReviewBrief,
  type ReviewElement,
  type ReviewFix,
  type ReviewIssue,
  type ReviewSeverity,
  reviewCanvas,
  summarizeReview,
} from "../lib/canvas-review";

type CanvasReviewPanelProps = {
  open: boolean;
  onClose: () => void;
  /** Read at open time so the review always reflects what is on the canvas now. */
  getElements: () => readonly ReviewElement[];
  getBackground: () => string;
  /** Select and scroll to the elements behind an issue. */
  onFocusElements: (ids: string[]) => void;
  onApplyFix: (fix: ReviewFix) => void;
  /** Project requirements from the share panel; review checks against them too. */
  brief?: ReviewBrief;
};

const SEVERITY_STYLE: Record<ReviewSeverity, { dot: string; label: string }> = {
  error: { dot: "bg-red-500", label: "必须改" },
  warn: { dot: "bg-amber-500", label: "建议看" },
  info: { dot: "bg-sky-500", label: "细节" },
};

export function CanvasReviewPanel({
  open,
  onClose,
  getElements,
  getBackground,
  onFocusElements,
  onApplyFix,
  brief,
}: CanvasReviewPanelProps) {
  const { t } = useLocale();
  const [issues, setIssues] = useState<ReviewIssue[]>([]);
  const [runCount, setRunCount] = useState(0);

  // Re-run when opened or when the user asks for a fresh pass. Keeping it
  // manual-on-open avoids scanning the scene on every keystroke.
  useEffect(() => {
    if (!open) return;
    const found = reviewCanvas(getElements(), getBackground(), brief);
    setIssues(found);
    setRunCount((n) => n + 1);
  }, [open, getElements, getBackground]);

  const summary = useMemo(() => summarizeReview(issues), [issues]);

  if (!open) return null;

  return (
    <div className="absolute top-16 right-3 z-30 flex max-h-[min(70vh,560px)] w-[320px] flex-col overflow-hidden rounded-[4px] border border-border bg-card shadow-xl">
      <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2.5">
        <div>
          <p className="text-[13px] font-semibold text-foreground">
            {t("画布巡检")}
          </p>
          <p className="text-[11px] text-muted-foreground">{summary}</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setIssues(reviewCanvas(getElements(), getBackground(), brief))
            }
            className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
            title={`第 ${runCount} 次检查`}
          >
            {t("重新检查")}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("关闭巡检")}
            className="rounded-md px-1.5 py-1 text-[13px] leading-none text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {issues.length === 0 ? (
          <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">
            {t("没有发现硬伤。字号、对比度、出血和遮挡都正常。")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {issues.map((issue) => {
              const style = SEVERITY_STYLE[issue.severity];
              return (
                <li key={issue.id} className="relative">
                  <button
                    type="button"
                    onClick={() => onFocusElements(issue.elementIds)}
                    disabled={issue.elementIds.length === 0}
                    className="w-full rounded-lg px-2 py-1.5 text-left transition-colors enabled:hover:bg-muted disabled:cursor-default"
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`}
                      />
                      <span className="text-[12px] font-medium text-foreground">
                        {issue.title}
                      </span>
                      <span className="ml-auto text-[10px] text-muted-foreground">
                        {style.label}
                      </span>
                    </span>
                    <span className="mt-0.5 block pl-3 text-[11px] leading-snug text-muted-foreground">
                      {issue.detail}
                    </span>
                  </button>
                  {issue.fix && (
                    <button
                      type="button"
                      onClick={() => onApplyFix(issue.fix!)}
                      className="absolute right-2 top-2 rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted"
                    >
                      {t("修复")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="border-t border-border px-3 py-1.5 text-[10px] text-muted-foreground">
        {t("本地规则检查，不会调用模型 · 点条目可定位元素")}
      </p>
    </div>
  );
}
