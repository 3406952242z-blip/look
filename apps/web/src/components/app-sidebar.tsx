"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { Fragment } from "react";
import { usePathname, useRouter } from "next/navigation";

import { CreditBalance } from "@/components/credits/credit-balance";
import { LoomicLogo } from "@/components/icons/loomic-logo";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { TOP_NAV_ITEMS, type NavItem } from "@/lib/nav-items";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Nav item definitions
// ---------------------------------------------------------------------------



// 手机上保留的入口：其余（品牌套件/委托/记忆/调研/探索）收进桌面侧栏
const MOBILE_NAV_HREFS = ["/home", "/projects", "/assets", "/discover"];
const MOBILE_NAV_ITEMS = TOP_NAV_ITEMS.filter((item) =>
  MOBILE_NAV_HREFS.includes(item.href),
);

const SETTINGS_ITEM: NavItem = {
  href: "/settings",
  label: "设置",
  description: "账号、模型与 API 配置",
  descriptionEn: "Account, models & API keys",
  viewBox: 20,
  icon: "M10 1.667a5 5 0 0 1 2.525 9.313c3.355 1.035 5.844 4.047 6.03 7.37.013.22-.167.4-.388.4h-.5a.423.423 0 0 1-.414-.4C17.02 14.982 13.88 11.9 10 11.9s-7.02 3.082-7.252 6.45a.423.423 0 0 1-.414.4h-.501c-.22 0-.4-.18-.389-.4.187-3.323 2.675-6.333 6.029-7.369A5 5 0 0 1 10 1.667m0 1.3a3.7 3.7 0 1 0 .001 7.401A3.7 3.7 0 0 0 10 2.967",
};

// ---------------------------------------------------------------------------
// Reusable nav-button with active indicator
// Touch target: min 44px on mobile, 36px on desktop (md+)
// ---------------------------------------------------------------------------

function NavButton({
  item,
  active,
}: {
  item: NavItem;
  active: boolean;
}) {
  const vb = `0 0 ${item.viewBox} ${item.viewBox}`;
  const { t, locale } = useLocale();
  const desc = locale === "zh" ? item.description : item.descriptionEn;

  return (
    <Link
      href={item.href}
      title={`${t(item.label)} — ${desc}`}
      aria-label={t(item.label)}
      className="group relative flex w-[76px] flex-col items-center gap-1 rounded-xl px-1.5 py-2.5 transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-muted/60"
    >
      {/* Animated active background */}
      {active && (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-xl bg-foreground/[0.07] ring-1 ring-foreground/10"
          transition={{ type: "spring", stiffness: 350, damping: 30 }}
        />
      )}
      <motion.svg
        aria-hidden="true"
        viewBox={vb}
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
        className={cn(
          "relative h-[22px] w-[22px]",
          active
            ? "text-foreground"
            : "text-muted-foreground group-hover:text-foreground",
        )}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.9 }}
        transition={{ type: "spring", stiffness: 400, damping: 17 }}
      >
        <path d={item.icon} />
      </motion.svg>
      <span
        className={cn(
          "relative whitespace-nowrap text-xs leading-none tracking-wide",
          active ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {t(item.label)}
      </span>
      {/* Hover intro card */}
      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs text-foreground shadow-md group-hover:block">
        {desc}
      </span>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Mobile bottom bar (visible below md breakpoint)
// Each item has min 48px touch target for comfortable tapping.
// ---------------------------------------------------------------------------

function MobileBottomBar() {
  const pathname = usePathname();
  // 桌面侧栏走 t()、手机底栏以前直出裸串：同一个导航两种语言，
  // 而手机用户恰恰更可能看不懂另一种语言。
  const { t } = useLocale();

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border bg-card/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="Main navigation"
    >
      {/* 10 个 48px 的项排在 375px 视口里必然互相挤压、文字折行压住图标，
          所以手机上只保留 5 个高频入口，其余仍在桌面侧栏可达。 */}
      {MOBILE_NAV_ITEMS.map((item) => {
        const active = isActive(item.href);
        const vb = `0 0 ${item.viewBox} ${item.viewBox}`;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={t(item.label)}
            className={cn(
              "flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors",
              active ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <svg
              aria-hidden="true"
              viewBox={vb}
              fill="currentColor"
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
            >
              <path d={item.icon} />
            </svg>
            <span className="max-w-full truncate text-xs font-medium leading-none">
              {t(item.label)}
            </span>
          </Link>
        );
      })}

      {/* Settings in bottom bar */}
      <Link
        href={SETTINGS_ITEM.href}
        aria-label={t(SETTINGS_ITEM.label)}
        className={cn(
          "flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors",
          isActive(SETTINGS_ITEM.href)
            ? "text-foreground"
            : "text-muted-foreground",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${SETTINGS_ITEM.viewBox} ${SETTINGS_ITEM.viewBox}`}
          fill="currentColor"
          xmlns="http://www.w3.org/2000/svg"
          className="h-6 w-6"
        >
          <path d={SETTINGS_ITEM.icon} />
        </svg>
        <span className="max-w-full truncate text-xs font-medium leading-none">
          {t(SETTINGS_ITEM.label)}
        </span>
      </Link>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// AppSidebar (desktop: icon rail, mobile: bottom nav bar)
// ---------------------------------------------------------------------------

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuth();

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const handleSignOut = async () => {
    await signOut();
    router.replace("/login");
  };

  return (
    <>
      {/* Desktop sidebar rail -- hidden below md */}
      <aside className="hidden h-screen w-[88px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border bg-card py-3 md:flex [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Logo */}
        <Link
          href="/home"
          title="Look"
          className="mb-1 flex h-9 w-9 items-center justify-center"
        >
          <motion.div
            whileHover={{ scale: 1.1, rotate: 8 }}
            whileTap={{ scale: 0.9 }}
            transition={{ type: "spring", stiffness: 400, damping: 17 }}
          >
            <LoomicLogo className="size-9 text-foreground" />
          </motion.div>
        </Link>

        {/* Top nav items —— 分三组：去哪里 / 做什么 / 辅助，组间一条细线 */}
        {TOP_NAV_ITEMS.map((item, i) => (
          <Fragment key={item.href}>
            {(i === 4 || i === 8) && (
              <div className="my-0.5 h-px w-8 shrink-0 bg-border" />
            )}
            <NavButton item={item} active={isActive(item.href)} />
          </Fragment>
        ))}

        {/* Spacer pushes bottom section down */}
        <div className="flex-1" />

        {/* Credits balance */}
        <CreditBalance />

        {/* Settings / Profile */}
        <NavButton item={SETTINGS_ITEM} active={isActive(SETTINGS_ITEM.href)} />

        {/* Sign out */}
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign out"
          aria-label="Sign out"
          className="flex size-10 shrink-0 items-center justify-center rounded-full md:size-9"
        >
          <motion.svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-5 text-muted-foreground"
            whileHover={{ scale: 1.15 }}
            whileTap={{ scale: 0.9 }}
            transition={{ type: "spring", stiffness: 400, damping: 17 }}
          >
            <path
              d="M3 4.5A2.5 2.5 0 0 1 5.5 2h5A2.5 2.5 0 0 1 13 4.5v1a.5.5 0 0 1-1 0v-1A1.5 1.5 0 0 0 10.5 3h-5A1.5 1.5 0 0 0 4 4.5v11A1.5 1.5 0 0 0 5.5 17h5a1.5 1.5 0 0 0 1.5-1.5v-1a.5.5 0 0 1 1 0v1A2.5 2.5 0 0 1 10.5 18h-5A2.5 2.5 0 0 1 3 15.5zm12.354-1.354a.5.5 0 0 0-.708.708L16.793 6H7.5a.5.5 0 0 0 0 1h9.293l-2.147 2.146a.5.5 0 0 0 .708.708l3-3a.5.5 0 0 0 0-.708z"
              transform="translate(0, 4)"
            />
          </motion.svg>
        </button>
      </aside>

      {/* Mobile bottom navigation bar */}
      <MobileBottomBar />
    </>
  );
}
