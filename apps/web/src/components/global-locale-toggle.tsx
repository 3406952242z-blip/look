"use client";

import { usePathname } from "next/navigation";

import { useLocale } from "@/lib/i18n";

/**
 * 公开页面（分享页、个人主页、Explore、登录、定价）没有顶栏，也就没有语言开关。
 * 这个悬浮按钮补上，让中英切换是全站行为，而不是"登录后才有"。
 *
 * 工作台各页已经有顶栏开关，这里按路径前缀避开，免出现两个开关。
 */
const WORKSPACE_PREFIXES = [
  "/home",
  "/projects",
  "/assets",
  "/skills",
  "/brand-kit",
  "/commissions",
  "/memories",
  "/connectors",
  "/settings",
  "/canvas",
];

export function GlobalLocaleToggle() {
  const pathname = usePathname() ?? "/";
  const { locale, setLocale } = useLocale();

  if (
    WORKSPACE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
      title={locale === "zh" ? "Switch to English" : "切换到中文"}
      aria-label={locale === "zh" ? "Switch to English" : "切换到中文"}
      className="fixed right-5 z-40 hidden h-10 min-w-[44px] lg:bottom-5 lg:inline-flex items-center justify-center rounded-full border border-border bg-card/90 px-3 text-xs font-medium text-foreground/80 shadow-sm backdrop-blur transition-colors hover:text-foreground"
    >
      {locale === "zh" ? "EN" : "中文"}
    </button>
  );
}
