"use client";

import { useEffect } from "react";

/**
 * 旧构建的 chunk 已经不在了，只有重载能救。
 *
 * 部署后仍开着的标签页攥着上一版的文件名，一切换路由 Next 就去取那个早已 404 的
 * /_next/static/chunks/... 文件，于是页面抛 "Loading chunk N failed"，被 error boundary
 * 接住、显示"页面出错了"——用户只能自己想到刷新。
 *
 * 这里监听这类错误并自动重载一次。用 sessionStorage 记「这一版已经重载过」，
 * 避免构建本身坏掉时无限刷新。
 */
const RELOAD_FLAG = "look:chunk-reload";

function isChunkError(message: string): boolean {
  return /Loading chunk [\w-]+ failed|ChunkLoadError|Loading CSS chunk/i.test(
    message,
  );
}

export function ChunkLoadRecovery() {
  useEffect(() => {
    const reloadOnce = (reason: string) => {
      try {
        const marker = sessionStorage.getItem(RELOAD_FLAG);
        if (marker === "1") return; // 这一版已经试过一次，别再刷
        sessionStorage.setItem(RELOAD_FLAG, "1");
      } catch {
        // 存不了就干脆不刷，宁可让用户看到错误页，也不要循环刷新
        return;
      }
      console.warn("[chunk-recovery] 检测到旧构建 chunk，重载一次：", reason);
      window.location.reload();
    };

    const onError = (event: ErrorEvent) => {
      const message = event?.message ?? "";
      if (isChunkError(message)) reloadOnce(message);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event?.reason;
      const message =
        typeof reason === "string" ? reason : (reason?.message ?? "");
      if (isChunkError(message)) reloadOnce(message);
    };
    // 重载成功后清掉标记，下次部署还能量一次
    const clearOnLoad = () => {
      try {
        sessionStorage.removeItem(RELOAD_FLAG);
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("load", clearOnLoad);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("load", clearOnLoad);
    };
  }, []);

  return null;
}
