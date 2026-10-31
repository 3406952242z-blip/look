"use client";

import { ThemeProvider } from "next-themes";
import { type ReactNode, useEffect } from "react";

import { AuthProvider } from "../lib/auth-context";
import { TierLimitToastProvider } from "./credits/tier-limit-toast";
import { ToastProvider } from "./toast";

/**
 * Keeps the first client-side errors where a screenshot can see them. A tab that
 * never finishes booting usually threw before any UI mounted, and the loading
 * screen would otherwise report a perfectly healthy backend and no reason.
 */
function ErrorCollector() {
  useEffect(() => {
    const w = window as unknown as { __errors?: string[] };
    w.__errors = w.__errors ?? [];
    const onError = (e: ErrorEvent) =>
      w.__errors?.push(`${e.message} @ ${e.filename}:${e.lineno}`);
    const onRejection = (e: PromiseRejectionEvent) => {
      const reason = e.reason as { message?: string } | undefined;
      w.__errors?.push(`unhandled: ${reason?.message ?? String(e.reason)}`);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <ErrorCollector />
      <AuthProvider>
        <ToastProvider>
          <TierLimitToastProvider>{children}</TierLimitToastProvider>
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
