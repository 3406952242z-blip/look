"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";

import { LoadingScreen } from "../../../components/loading-screen";
import {
  ApiApplicationError,
  ApiAuthError,
  fetchViewer,
} from "../../../lib/server-api";
import { getSupabaseBrowserClient } from "../../../lib/supabase-browser";

const CALLBACK_TIMEOUT_MS = 5_000;

function loginErrorUrl(error: string): string {
  return `/login?${new URLSearchParams({ error }).toString()}`;
}

function AuthCallbackPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const code = searchParams.get("code");
    const providerError = searchParams.get("error");

    if (providerError) {
      router.replace(loginErrorUrl(providerError));
      return;
    }

    if (!code) {
      router.replace(loginErrorUrl("auth_callback_missing_code"));
      return;
    }

    const supabase = getSupabaseBrowserClient();

    // 之前用的是 `cancelled` 标志 + 在 cleanup 里把它置 true：
    // StrictMode 下 effect 会 mount→cleanup→mount，第一次发起的 exchange 被 cleanup
    // 判成"已取消"，而第二次又被 started 挡住直接 return —— 页面永远停在 LoadingScreen，
    // 登录这一整条路就废了。现在改成"谁先导航谁生效"，不再随卸载放弃登录。
    let navigated = false;
    const go = (url: string) => {
      if (navigated) return;
      navigated = true;
      router.replace(url);
    };
    const timeoutId = window.setTimeout(() => {
      go(loginErrorUrl("auth_callback_timeout"));
    }, CALLBACK_TIMEOUT_MS);

    void (async () => {
      try {
        const { data, error } =
          await supabase.auth.exchangeCodeForSession(code);

        if (error || !data.session?.access_token) {
          go(loginErrorUrl("auth_exchange_failed"));
          return;
        }

        try {
          await fetchViewer(data.session.access_token);
        } catch (viewerError) {
          if (
            viewerError instanceof ApiAuthError ||
            viewerError instanceof ApiApplicationError ||
            viewerError instanceof Error
          ) {
            go(loginErrorUrl("viewer_bootstrap_failed"));
            return;
          }

          go(loginErrorUrl("viewer_bootstrap_failed"));
          return;
        }

        go("/home");
      } catch {
        go(loginErrorUrl("auth_exchange_failed"));
      } finally {
        clearTimeout(timeoutId);
      }
    })();

    // 卸载只清定时器：正在进行的 exchange 要让它跑完并完成跳转，
    // 否则（StrictMode / 参数变化重跑）会留下一个永远不结束的加载页。
    return () => {
      clearTimeout(timeoutId);
    };
  }, [router, searchParams]);

  return <LoadingScreen />;
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <AuthCallbackPageContent />
    </Suspense>
  );
}
