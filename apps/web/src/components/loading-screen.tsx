"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";

/**
 * Full-screen loading screen with the animated look "framing eye".
 * - Corner brackets: gentle pulse (the viewfinder breathing)
 * - Accent ticks + catchlight: the brand's spark of attention
 */
export function LoadingScreen() {
  const { t } = useLocale();
  // A spinner with no information is unanswerable: "it keeps loading" could be a
  // stale bundle, a dead API or an auth that never resolved. After a few seconds
  // this reports the running build, whether the API answers, and lets the user
  // reload — which turns a screenshot into a diagnosis.
  const [probe, setProbe] = useState<{
    build: string;
    api: string;
    session: string;
    viewer: string;
  } | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const started = Date.now();

    (async () => {
      let build = "?";
      let api = "?";
      try {
        const r = await fetch("/build-id", { cache: "no-store" });
        build = ((await r.json()) as { buildId?: string }).buildId ?? "?";
      } catch {
        build = "unreachable";
      }
      try {
        const t = Date.now();
        const r = await fetch("/api/health", { cache: "no-store" });
        api = `${r.status} ${Date.now() - t}ms`;
      } catch {
        api = "unreachable";
      }
      // The spinner alone cannot distinguish "auth never resolved" from "the gated
      // fetch is hanging", so read what the browser actually holds and ask the one
      // protected endpoint the workspace needs.
      let session = "none";
      let viewer = "-";
      try {
        const key = Object.keys(localStorage).find((k) =>
          k.includes("auth-token"),
        );
        const raw = key ? localStorage.getItem(key) : null;
        if (raw) {
          const parsed = JSON.parse(raw) as {
            access_token?: string;
            expires_at?: number;
          };
          const token = parsed.access_token;
          session = token ? `yes(len=${token.length})` : "empty";
          if (token) {
            const t = Date.now();
            const r = await fetch("/api/viewer", {
              headers: { authorization: `Bearer ${token}` },
              cache: "no-store",
            });
            viewer = `${r.status} ${Date.now() - t}ms`;
          }
        }
      } catch (err) {
        session = `err:${String(err).slice(0, 20)}`;
      }
      if (!cancelled) setProbe({ build, api, session, viewer });
    })();

    const timer = setTimeout(() => setSlow(true), 5_000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void started;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-5">
        <div className="animate-logo-float">
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="size-14 text-foreground"
          >
            {/* Viewfinder brackets */}
            <g
              stroke="currentColor"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-pulse"
            >
              <path d="M14 34 V24 Q14 14 24 14 H34" />
              <path d="M66 14 H76 Q86 14 86 24 V34" />
              <path d="M86 66 V76 Q86 86 76 86 H66" />
              <path d="M34 86 H24 Q14 86 14 76 V66" />
            </g>
            {/* focus reticle ticks — brand accent */}
            <g fill="#C9E545">
              <circle cx="50" cy="33" r="2.2" />
              <circle cx="50" cy="67" r="2.2" />
              <circle cx="33" cy="50" r="2.2" />
              <circle cx="67" cy="50" r="2.2" />
            </g>
            {/* iris ring */}
            <circle
              cx="50"
              cy="50"
              r="24"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            {/* pupil — the "lens breathing" of the loading state */}
            <circle
              cx="50"
              cy="50"
              r="13"
              fill="currentColor"
              className="animate-pulse"
            />
            <circle cx="55.5" cy="44.5" r="3.2" fill="#C9E545" />
          </svg>
        </div>
        <span className="text-sm font-semibold tracking-[0.3em] text-foreground/70 lowercase">
          look
        </span>
        <div className="flex items-center gap-1">
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:0ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:160ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:320ms]" />
        </div>

        {slow && (
          <div className="max-w-[300px] text-center text-[11px] leading-relaxed text-foreground/40">
            {(() => {
              const w = window as unknown as Record<string, unknown>;
              const boot = w.__authBoot as Record<string, unknown> | undefined;
              const errs = (w.__errors as string[] | undefined) ?? [];
              return (
                <>
                  auth{" "}
                  {boot
                    ? `loading=${String(boot.loading)} user=${String(boot.hasUser)} stored=${String(boot.stored)}`
                    : "provider 未上报"}
                  {errs.length > 0 && (
                    <div className="mt-1 break-words text-red-500/80">
                      err: {errs[0]?.slice(0, 120)}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {slow && (
          <div className="mt-2 flex flex-col items-center gap-2 text-center">
            <p className="max-w-[280px] text-xs leading-relaxed text-foreground/50">
              {t("加载超过 5 秒")}
              <br />
              构建 {probe?.build ?? "读取中"} · 接口 {probe?.api ?? "读取中"}
              <br />
              会话 {probe?.session ?? "读取中"} · viewer {probe?.viewer ?? "-"}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border border-foreground/20 px-3 py-1 text-xs text-foreground/70"
            >
              {t("重新加载")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
