"use client";

import { useLocale } from "@/lib/i18n";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

/**
 * TapNow-style pill toggle: cycles 浅色 ↔ 深色 (next-themes persists the
 * choice; the canvas + whole app follow via the `.dark` class).
 */
export function ThemeToggle() {
  const { t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isDark = mounted && resolvedTheme === "dark";

  return (
    <button
      type="button"
      title={t(isDark ? "切换到浅色版" : "切换到深色版")}
      aria-label={t(isDark ? "切换到浅色版" : "切换到深色版")}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card/70 text-foreground/70 shadow-card backdrop-blur-lg transition-colors hover:bg-card hover:text-foreground cursor-pointer sm:h-8 sm:w-8"
    >
      {isDark ? (
        // Sun — switch to light
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
        >
          <circle cx="12" cy="12" r="4" />
          <path
            d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        // Moon — switch to dark
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
        >
          <path
            d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}
