"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { CreditBalance } from "@/components/credits/credit-balance";
import { LoomicLogo } from "@/components/icons/loomic-logo";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Nav item definitions
// ---------------------------------------------------------------------------

interface NavItem {
  href: string;
  label: string;
  /** Short intro shown on hover (Chinese). */
  description: string;
  /** English variant of the intro. */
  descriptionEn: string;
  /** SVG path `d` attribute */
  icon: string;
  /** viewBox dimensions (square), e.g. 20 -> "0 0 20 20" */
  viewBox: number;
}

const TOP_NAV_ITEMS: NavItem[] = [
  {
    href: "/toolbox",
    label: "工具",
    description: "本地图像工具：白底、无缝、换色",
    descriptionEn:
      "Local image tools: white background, seamless tile, recolor",
    viewBox: 20,
    icon: "M17.35 2.6a4.9 4.9 0 0 0-6.2 6.2l-7.4 7.4a1.35 1.35 0 0 0 0 1.9l1.35 1.35a1.35 1.35 0 0 0 1.9 0l7.4-7.4a4.9 4.9 0 0 0 6.2-6.2l-2.6 2.6-2.45-.65-.65-2.45zM3.6 16.4a.4.4 0 0 1 0-.57l6.9-6.9a.4.4 0 0 1 .57.57l-6.9 6.9a.4.4 0 0 1-.57 0z",
  },
  {
    href: "/assets",
    label: "素材",
    description: "全局素材库：上传文件、生成物与品牌素材",
    descriptionEn: "Global library for uploads, outputs & brand assets",
    viewBox: 20,
    icon: "M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v11a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 15.5zM5.5 3.5c-.55 0-1 .45-1 1v11c0 .55.45 1 1 1h9c.55 0 1-.45 1-1v-11c0-.55-.45-1-1-1zM6 14l2.3-2.6 1.7 1.8 2.1-3 2 3.8zM7 6.5A1.5 1.5 0 1 0 7 9.5a1.5 1.5 0 0 0 0-3z",
  },
  {
    href: "/discover",
    label: "探索",
    description: "浏览公开案例、技能与创作者作品",
    descriptionEn: "Browse public cases, skills & creators",
    viewBox: 20,
    icon: "M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16m0 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13m0 2.2a4.3 4.3 0 1 0 0 8.6 4.3 4.3 0 0 0 0-8.6m0 1.5a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6",
  },

  {
    href: "/home",
    label: "首页",
    description: "创作入口：输入想法，AI 即刻出图",
    descriptionEn: "Start creating — type an idea, AI delivers",
    viewBox: 20,
    icon: "M8.69 2.136a2 2 0 0 1 2.62 0l5.655 4.905A3 3 0 0 1 18 9.307v7.194a1.5 1.5 0 0 1-1.5 1.5h-3c-.777 0-1.415-.59-1.493-1.347L12 16.501v-5.188a.6.6 0 0 0-.48-.588l-.12-.011H8.6a.6.6 0 0 0-.6.6V16.5A1.5 1.5 0 0 1 6.5 18h-3A1.5 1.5 0 0 1 2 16.5V9.307c0-.815.332-1.593.915-2.157l.119-.11zm1.769.983a.7.7 0 0 0-.918 0L3.886 8.023A1.7 1.7 0 0 0 3.3 9.307v7.194c0 .11.09.2.2.2h3a.2.2 0 0 0 .2-.2v-5.188a1.9 1.9 0 0 1 1.9-1.9H11.4c1.05.001 1.9.851 1.9 1.9v5.188c0 .11.09.2.2.2h3a.2.2 0 0 0 .2-.2V9.307a1.7 1.7 0 0 0-.587-1.284z",
  },
  {
    href: "/projects",
    label: "项目",
    description: "管理你的所有创作项目与画布",
    descriptionEn: "Manage every project and canvas",
    viewBox: 20,
    icon: "M8.968 2.004c.69.038 1.337.361 1.782.895l1 1.201c.138.166.335.27.548.294l.092.006h3.087A2.523 2.523 0 0 1 18 6.923v8.554l-.013.258a2.524 2.524 0 0 1-2.252 2.252l-.258.013H4.522a2.524 2.524 0 0 1-2.51-2.265L2 15.477V4.522A2.523 2.523 0 0 1 4.522 2H8.83zM3.3 15.477c0 .675.547 1.223 1.222 1.223h10.955c.675 0 1.223-.548 1.223-1.223V9.4H3.3zM4.522 3.3c-.674 0-1.222.547-1.222 1.222V8.1h13.4V6.923c0-.675-.547-1.223-1.223-1.223H12.39a2.14 2.14 0 0 1-1.64-.768l-1-1.2A1.2 1.2 0 0 0 8.83 3.3z",
  },
  {
    href: "/brand-kit",
    label: "品牌套件",
    description: "保存品牌色、字体与风格，生成自动贴合",
    descriptionEn: "Brand colours, fonts & style — auto-applied",
    viewBox: 18,
    icon: "M6.938 1.5c.545 0 1.056.156 1.488.426a2.8 2.8 0 0 1 1.5.375l2.273 1.312c.473.273.837.663 1.076 1.113.45.239.84.603 1.112 1.075L15.7 8.074a2.81 2.81 0 0 1-1.03 3.842l-6.966 4.021A4.125 4.125 0 0 1 1.5 12.376V4.313A2.813 2.813 0 0 1 4.313 1.5zm-.563 10.875a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0m7.175-5.774a2.8 2.8 0 0 1-.321.854l-3.46 5.99 4.339-2.503a1.69 1.69 0 0 0 .617-2.305zM7.5 12.375a1.875 1.875 0 1 1-3.75 0 1.875 1.875 0 0 1 3.75 0m-4.875 0a3 3 0 1 0 6 0V4.313a1.684 1.684 0 0 0-1.687-1.688H4.313c-.932 0-1.688.756-1.688 1.688zm7.125-1.144 2.505-4.338a1.685 1.685 0 0 0-.618-2.306L9.6 3.412c.096.283.149.585.149.9z",
  },
  {
    href: "/commissions",
    label: "委托",
    description: "固定产出的物料，按节奏自动出图",
    descriptionEn: "Recurring deliverables on a cadence",
    viewBox: 20,
    icon: "M5.75 2a.75.75 0 0 1 .75.75V4h7V2.75a.75.75 0 0 1 1.5 0V4h1.25A2.75 2.75 0 0 1 19 6.75v8.5A2.75 2.75 0 0 1 16.25 18H3.75A2.75 2.75 0 0 1 1 15.25v-8.5A2.75 2.75 0 0 1 3.75 4H5V2.75A.75.75 0 0 1 5.75 2M3.75 5.5c-.69 0-1.25.56-1.25 1.25v1h15v-1c0-.69-.56-1.25-1.25-1.25zm13.75 3.75h-15v6c0 .69.56 1.25 1.25 1.25h12.5c.69 0 1.25-.56 1.25-1.25zM6.5 11a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-1.5 0v-.5A.75.75 0 0 1 6.5 11m3.5 0a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-1.5 0v-.5A.75.75 0 0 1 10 11m3.5 0a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-1.5 0v-.5a.75.75 0 0 1 .75-.75",
  },
  {
    href: "/memories",
    label: "记忆",
    description: "它记得的关于你的事，随时可改",
    descriptionEn: "What the agent remembers about you",
    viewBox: 20,
    icon: "M10 2.5a7.5 7.5 0 0 1 5.3 12.8l2.2 2.2a.75.75 0 1 1-1.06 1.06l-2.2-2.2A7.5 7.5 0 1 1 10 2.5m0 1.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12m0 2.25c.9 0 1.7.3 2.3.8a.75.75 0 1 1-.96 1.15A2.4 2.4 0 0 0 10 10.75c-.5 0-1 .16-1.34.45a.75.75 0 0 1-.96-1.15A3.9 3.9 0 0 1 10 6.25M7.5 12.5a1 1 0 1 1 2 0 1 1 0 0 1-2 0m3.5 0a1 1 0 1 1 2 0 1 1 0 0 1-2 0",
  },
  {
    href: "/skills",
    label: "技能",
    description: "可复用的创作技能，/ 一键调用",
    descriptionEn: "Reusable creation skills, invoke with /",
    viewBox: 24,
    icon: "M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z",
  },
  {
    href: "/connectors",
    label: "调研",
    description: "公开网页连接器与项目调研报告",
    descriptionEn: "Public sources and design research",
    viewBox: 20,
    icon: "M9.25 2.5a6.75 6.75 0 1 0 4.2 12.04l3.51 3.51 1.06-1.06-3.51-3.51A6.75 6.75 0 0 0 9.25 2.5m0 1.5a5.25 5.25 0 1 1 0 10.5 5.25 5.25 0 0 1 0-10.5m-.75 2.25v3.1l2.15 1.25.75-1.3L10 8.48V6.25z",
  },
];

// 手机上保留的入口：其余（品牌套件/委托/记忆/调研/探索）收进桌面侧栏
const MOBILE_NAV_HREFS = ["/home", "/projects", "/assets", "/skills"];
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
      className="group relative flex w-[68px] flex-col items-center gap-1.5 rounded-xl px-1.5 py-2.5 transition-colors duration-[120ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
    >
      {/* Animated active background */}
      {active && (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-xl bg-accent/15 ring-1 ring-accent/40"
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
          "relative text-[12px] leading-none tracking-wide",
          active ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {t(item.label)}
      </span>
      {/* Hover intro card */}
      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1.5 text-[11px] text-foreground shadow-md group-hover:block">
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
            <span className="max-w-full truncate text-[11px] font-medium leading-none">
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
        <span className="max-w-full truncate text-[11px] font-medium leading-none">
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
      <aside className="hidden md:flex h-screen w-[80px] flex-col items-center gap-1.5 border-r border-border bg-card py-4">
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

        {/* Top nav items */}
        {TOP_NAV_ITEMS.map((item) => (
          <NavButton key={item.href} item={item} active={isActive(item.href)} />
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
          className="flex h-11 w-11 items-center justify-center rounded-full md:h-9 md:w-9"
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
