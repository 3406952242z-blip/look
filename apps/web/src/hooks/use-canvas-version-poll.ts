"use client";

import { useEffect, useRef } from "react";

/**
 * 画布版本轮询：服务端改过画布就回调一次。
 *
 * 为什么要有它：agent 与 worker 会直接写 canvases 表，而前端的 canvas.sync 只在 run
 * 流式期间发给发起它的标签页。流结束后才落库的图（worker 兜底）、另一个标签页里的修改，
 * 当前标签页一概收不到——表现就是"图生成了但画布上什么都没有"。
 *
 * 轮询的是 /version（只查 updated_at，几百毫秒），不是整个画布（能到几 MB）。
 * 页面不可见时跳过，不白烧请求。
 */
export function useCanvasVersionPoll({
  canvasId,
  accessToken,
  onChanged,
  intervalMs = 5000,
  enabled = true,
}: {
  canvasId: string | undefined;
  accessToken: string | undefined;
  onChanged: () => void;
  intervalMs?: number;
  enabled?: boolean;
}) {
  const lastVersion = useRef<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  useEffect(() => {
    if (!enabled || !canvasId || !accessToken) return;

    const base = process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "";
    let stopped = false;
    let inFlight = false;

    const tick = async () => {
      if (stopped || inFlight) return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      )
        return;
      inFlight = true;
      try {
        const res = await fetch(`${base}/api/canvases/${canvasId}/version`, {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return;
        const body = (await res.json()) as { updatedAt?: string | null };
        const version = body.updatedAt ?? null;
        if (version && lastVersion.current && version !== lastVersion.current) {
          onChangedRef.current();
        }
        if (version) lastVersion.current = version;
      } catch {
        /* 网络抖动不算错，下一轮再来 */
      } finally {
        inFlight = false;
      }
    };

    void tick();
        const timer = setInterval(tick, intervalMs);

        // tick 在页面 hidden 时直接 return，回来后的第一拍只把 lastVersion 记成新值、
        // 不触发回调 —— 于是「切到别的标签页时 agent 改了画布」这件事被静默吞掉，
        // 画布停在旧场景，用户随便动一下就把改动覆盖回去。
        // 所以页面重新可见时强制同步一次，不依赖版本号比较。
        const onVisible = () => {
          if (document.visibilityState === "visible") onChangedRef.current();
        };
        document.addEventListener("visibilitychange", onVisible);

        return () => {
          stopped = true;
          clearInterval(timer);
          document.removeEventListener("visibilitychange", onVisible);
        };
  }, [canvasId, accessToken, intervalMs, enabled]);
}
