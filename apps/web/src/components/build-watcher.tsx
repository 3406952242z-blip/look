"use client";

import { useEffect } from "react";

// A tab that stays open keeps its JavaScript in memory. After a deploy its
// chunks no longer exist, so the page can hang on a loading screen forever and
// no amount of backend fixing reaches it — only a reload does. This compares the
// build id it first saw with the one now running and reloads once when they
// differ, so an open tab heals itself instead of waiting for the user to notice.
let baseline: string | null = null;

export function BuildWatcher() {
  useEffect(() => {
    let reloaded = false;

    const check = async () => {
      if (reloaded) return;
      try {
        const res = await fetch("/build-id", { cache: "no-store" });
        if (!res.ok) return;
        const { buildId } = (await res.json()) as { buildId?: string | null };
        if (!buildId) return;
        if (baseline === null) {
          baseline = buildId;
          return;
        }
        if (buildId !== baseline) {
          reloaded = true;
          window.location.reload();
        }
      } catch {
        // Offline or the server is restarting: stay put, next check will retry.
      }
    };

    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(() => void check(), 60_000);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      clearInterval(timer);
    };
  }, []);

  return null;
}
