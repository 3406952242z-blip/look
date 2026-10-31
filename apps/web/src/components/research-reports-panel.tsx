"use client";

import { useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import {
  type DesignResearchReport,
  fetchResearchReports,
} from "../lib/server-api";

export function ResearchReportsPanel({
  accessToken,
  projectId,
}: { accessToken: string; projectId: string }) {
  const { t } = useLocale();
  const [reports, setReports] = useState<DesignResearchReport[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try {
      setReports((await fetchResearchReports(accessToken, projectId)).reports);
    } catch {
      setReports([]);
    }
  }, [accessToken, projectId]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return (
    <div className="pointer-events-auto absolute right-3 top-3 z-20 w-[min(360px,calc(100vw-1.5rem))]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="rounded-lg border bg-card/90 px-3 py-2 text-xs font-medium shadow-sm backdrop-blur"
      >
        {t("调研报告")}
        {reports.length ? ` · ${reports.length}` : ""}
      </button>
      {open && (
        <div className="mt-2 max-h-[70vh] overflow-auto rounded-xl border bg-card p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">{t("项目调研")}</span>
            <button
              type="button"
              className="text-xs text-muted-foreground"
              onClick={() => void load()}
            >
              {t("刷新")}
            </button>
          </div>
          {reports.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t(
                "暂无保存的调研。让 Agent 使用 design_research 并传入项目上下文。",
              )}
            </p>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const result = report.results as {
                  results?: Array<{
                    title?: string;
                    summary?: string;
                    sourceUrl?: string;
                    moodboardLinks?: string[];
                  }>;
                  errors?: Array<{ url: string; error: string }>;
                };
                return (
                  <article key={report.id} className="border-t pt-2">
                    <p className="text-xs font-medium">{report.query}</p>
                    {result.results?.map((item, index) => (
                      <div
                        key={`${report.id}-${index}`}
                        className="mt-2 space-y-1"
                      >
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-medium underline"
                        >
                          {item.title || item.sourceUrl}
                        </a>
                        <p className="text-xs leading-5 text-muted-foreground">
                          {item.summary}
                        </p>
                        {item.moodboardLinks?.length ? (
                          <div className="flex flex-wrap gap-1">
                            {item.moodboardLinks.slice(0, 4).map((link) => (
                              <a
                                key={link}
                                href={link}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-muted-foreground underline"
                              >
                                {t("参考图")}
                              </a>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                    {result.errors?.map((error) => (
                      <p
                        key={`${report.id}-${error.url}`}
                        className="mt-1 text-[10px] text-destructive"
                      >
                        {error.url || "来源"}：{error.error}
                      </p>
                    ))}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
