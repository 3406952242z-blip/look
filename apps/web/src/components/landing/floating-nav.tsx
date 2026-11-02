"use client";

import { LoomicLogo } from "@/components/icons/loomic-logo";
import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, Moon, Sun, X } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * 首页顶栏。
 *
 * 和旧版的区别：
 * - 不做"悬浮胶囊"，一开始就是一根压在纸上的细线；滚动后才垫一层半透明白。
 * - 链接的下划线从左往右长，不做 hover 变色 —— 变色是最廉价的反馈。
 * - 右边留一个 ⌘K，和全站命令面板同一个入口，鼠标用户也能用。
 */

const NAV_LINKS = [
  { label: "功能", href: "#features" },
  { label: "案例", href: "#showcase" },
  { label: "定价", href: "#pricing" },
] as const;

function handleAnchorClick(
  e: React.MouseEvent<HTMLAnchorElement>,
  href: string,
  onClose?: () => void,
) {
  if (href.startsWith("#")) {
    e.preventDefault();
    document.querySelector(href)?.scrollIntoView({ behavior: "smooth" });
    onClose?.();
  }
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="size-9" aria-hidden="true" />;

  return (
    <button
      type="button"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      aria-label="切换深浅色"
      className="key-press grid size-9 place-items-center text-muted-foreground hover:text-foreground"
    >
      {theme === "dark" ? (
        <Sun className="size-4" strokeWidth={1.6} />
      ) : (
        <Moon className="size-4" strokeWidth={1.6} />
      )}
    </button>
  );
}

function PaletteHint() {
  const { t } = useLocale();
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("look:palette"))}
      className="key-press hidden items-center gap-2 border border-border px-2.5 py-1.5 text-muted-foreground hover:border-foreground/35 hover:text-foreground md:inline-flex"
      aria-label={t("命令面板")}
    >
      <span className="font-mono text-[11px] leading-none">⌘K</span>
    </button>
  );
}

export function FloatingNav() {
  const { t } = useLocale();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[background-color,backdrop-filter,border-color] duration-300",
        scrolled
          ? "border-b border-border bg-background/85 backdrop-blur-md"
          : "border-b border-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-6 sm:px-10">
        <Link href="/" className="group flex items-baseline gap-2.5">
          <LoomicLogo className="size-5 translate-y-0.5 text-foreground" />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">
            Look
          </span>
        </Link>

        <nav
          className="hidden items-center gap-7 md:flex"
          aria-label="Main navigation"
        >
          {NAV_LINKS.map(({ label, href }) => (
            <a
              key={href}
              href={href}
              onClick={(e) => handleAnchorClick(e, href)}
              className="link-ink text-[13.5px] text-foreground/75 hover:text-foreground"
            >
              {t(label)}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <PaletteHint />
          <ThemeToggle />
          <Link
            href="/login"
            className="key-press hidden h-9 items-center bg-foreground px-4 text-[13.5px] font-medium text-background hover:bg-accent hover:text-accent-foreground md:inline-flex"
          >
            {t("开始创作")}
          </Link>
          <button
            type="button"
            className="key-press grid size-9 place-items-center text-foreground md:hidden"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="切换菜单"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? (
              <X className="size-4.5" strokeWidth={1.6} />
            ) : (
              <Menu className="size-4.5" strokeWidth={1.6} />
            )}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-border bg-background md:hidden"
          >
            <nav className="px-6 py-4" aria-label="Mobile navigation">
              {NAV_LINKS.map(({ label, href }, i) => (
                <motion.a
                  key={href}
                  href={href}
                  onClick={(e) =>
                    handleAnchorClick(e, href, () => setMobileOpen(false))
                  }
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * i, duration: 0.24 }}
                  className="block border-b border-border/70 py-3.5 text-[15px] text-foreground/85"
                >
                  {t(label)}
                </motion.a>
              ))}
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="mt-4 flex h-11 items-center justify-center bg-foreground text-[14px] font-medium text-background"
              >
                {t("开始创作")}
              </Link>
            </nav>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
