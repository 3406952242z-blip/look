"use client";

import { Modal } from "@/components/ui/modal";

/**
 * StoryboardDialog — P2 动态分镜
 *
 * 粘贴脚本 → LLM 拆分镜表（镜号/画面/台词/时长）→ 逐镜生成 16:9 预览图
 * → ffmpeg 拼成带字幕的预览片 → 一键插入画布播放。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { insertVideoOnCanvas } from "@/lib/canvas-elements";
import { useLocale } from "@/lib/i18n";
import {
  type StoryboardStatus,
  getStoryboard,
  startStoryboard,
} from "@/lib/server-api";

export function StoryboardDialog({
  accessToken,
  excalidrawApi,
  onClose,
}: {
  accessToken: string;
  excalidrawApi: any;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [script, setScript] = useState("");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<StoryboardStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const handleRun = useCallback(async () => {
    if (!script.trim() || running) return;
    setRunning(true);
    setError(null);
    setStatus(null);
    try {
      const { jobId } = await startStoryboard(accessToken, script.trim());
      pollRef.current = setInterval(async () => {
        try {
          const s = await getStoryboard(accessToken, jobId);
          setStatus(s);
          if (s.status === "done" || s.status === "error") {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            setRunning(false);
            if (s.status === "error") setError(s.error ?? "生成失败");
          }
        } catch (e) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setRunning(false);
          setError(e instanceof Error ? e.message : "查询失败");
        }
      }, 3000);
    } catch (e) {
      setRunning(false);
      setError(e instanceof Error ? e.message : "启动失败");
    }
  }, [script, running, accessToken]);

  const handleInsert = useCallback(async () => {
    if (!status?.videoUrl) return;
    try {
      await insertVideoOnCanvas(excalidrawApi, {
        type: "video",
        title: "分镜预览片",
        url: status.videoUrl,
        mimeType: "video/mp4",
        width: 1920,
        height: 1080,
      });
      onClose();
    } catch (e) {
      console.error("[storyboard-insert] failed:", e);
      setError(e instanceof Error ? e.message : "插入画布失败");
    }
  }, [status, excalidrawApi, onClose]);

  return createPortal(
    <Modal open onClose={onClose}>
      <div className="w-[640px] max-w-[95vw] rounded-2xl border-[0.5px] border-border bg-card p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            {t("动态分镜")}
          </h3>
          <button
            type="button"
            onClick={() => !running && onClose()}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            {t("关闭")}
          </button>
        </div>

        <p className="mb-2 text-xs text-muted-foreground">
          {t(
            "粘贴脚本（可分段）→ 自动拆分镜表 → 逐镜出预览图 → 拼成带字幕预览片落画布。",
          )}
        </p>

        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          disabled={running}
          placeholder={
            "示例：\n一辆复古红色汽车停在雪山下的木屋前，晨光洒落。\n车主走向车辆，抚摸车顶，微笑。\n汽车驶过海岸公路，海浪拍岸。"
          }
          className="mb-2 h-28 w-full resize-none rounded-lg border border-border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
        />

        {status && status.shots.length > 0 && (
          <div className="mb-2 max-h-56 overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  <th className="px-2 py-1">{t("镜号")}</th>
                  <th className="px-2 py-1">{t("画面")}</th>
                  <th className="px-2 py-1">{t("台词")}</th>
                  <th className="px-2 py-1">{t("时长")}</th>
                  <th className="px-2 py-1">{t("预览图")}</th>
                </tr>
              </thead>
              <tbody>
                {status.shots.map((s) => (
                  <tr key={s.shot} className="border-t border-border">
                    <td className="px-2 py-1 text-foreground">{s.shot}</td>
                    <td className="max-w-[220px] px-2 py-1 text-muted-foreground">
                      {s.visual}
                    </td>
                    <td className="max-w-[120px] px-2 py-1 text-muted-foreground">
                      {s.dialogue || "—"}
                    </td>
                    <td className="px-2 py-1 text-muted-foreground">
                      {s.duration}s
                    </td>
                    <td className="px-2 py-1">
                      {s.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={s.imageUrl}
                          alt=""
                          className="h-8 w-14 rounded object-cover"
                        />
                      ) : (
                        <span className="text-muted-foreground">…</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error && (
          <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {status?.phase ?? ""}
          </span>
          <div className="flex gap-2">
            {status?.status === "done" && status.videoUrl && (
              <>
                <a
                  href={status.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-muted px-3 py-1.5 text-xs text-foreground hover:text-foreground/80"
                >
                  {t("预览片 ↗")}
                </a>
                <button
                  type="button"
                  onClick={() => void handleInsert()}
                  className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground"
                >
                  {t("插入画布")}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={!script.trim() || running}
              onClick={() => void handleRun()}
              className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
            >
              {running ? "生成中…" : "开始分镜"}
            </button>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
