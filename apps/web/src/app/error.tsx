"use client";

import { useLocale } from "@/lib/i18n";

/**
 * Last line of defence. A throw inside a client component unmounts the React tree
 * and leaves whatever the server rendered on screen — which for a gated route is
 * the loading screen, indistinguishable from a slow network. Rendering the message
 * here turns "it never loads" into the actual sentence that failed.
 */
export default function AppError({
  error,
  reset,
}: { error: Error; reset: () => void }) {
  const { t } = useLocale();
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-sm font-semibold text-foreground">
        {t("页面出错了 / Something broke")}
      </p>
      <p className="break-words text-xs text-foreground/60">{error.message}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-2 rounded-md border border-foreground/20 px-3 py-1.5 text-xs text-foreground/70 hover:bg-foreground/5"
      >
        {t("重试 / Try again")}
      </button>
    </div>
  );
}
