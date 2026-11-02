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
    href: "/assets",
    label: "素材",
    description: "全局素材库：上传文件、生成物与品牌素材",
    descriptionEn: "Global library for uploads, outputs & brand assets",
    viewBox: 20,
    icon: "M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v11a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 15.5zM5.5 3.5c-.55 0-1 .45-1 1v11c0 .55.45 1 1 1h9c.55 0 1-.45 1-1v-11c0-.55-.45-1-1-1zM6 14l2.3-2.6 1.7 1.8 2.1-3 2 3.8zM7 6.5A1.5 1.5 0 1 0 7 9.5a1.5 1.5 0 0 0 0-3z",
  },
  {
    href: "/explore",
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

// ---------------------------------------------------------------------------
// 导航分组：入口多到十几个之后，一长条图标比什么都难找。
// 分成「创作 / 工作 / 系统」三组，中间用一条细线断开，扫一眼就知道自己在哪。
// ---------------------------------------------------------------------------

const GROUPS: Array<{ key: string; zh: string; items: string[] }> = [
  {
    key: "create",
    zh: "创作",
    items: ["/home", "/projects", "/assets", "/skills"],
  },
  {
    key: "work",
    zh: "工作",
    items: [
      "/brand-kit",
      "/commissions",
      "/memories",
      "/connectors",
      "/explore",
    ],
  },
];

/** 手机上保留的入口：其余（品牌套件/委托/记忆/调研/探索）收进桌面侧栏 */
const MOBILE_NAV_HREFS = ["/home", "/projects", "/assets", "/skills"];

const SETTINGS_ITEM: NavItem = {
  href: "/settings",
  label: "设置",
  description: "账号、模型与 API 配置",
  descriptionEn: "Account, models & API keys",
  viewBox: 20,
  icon: "M10 1.667a5 5 0 0 1 2.525 9.313c3.355 1.035 5.844 4.047 6.03 7.37.013.22-.167.4-.388.4h-.5a.423.423 0 0 1-.414-.4C17.02 14.982 13.88 11.9 10 11.9s-7.02 3.082-7.252 6.45a.423.423 0 0 1-.414.4h-.501c-.22 0-.4-.18-.389-.4.187-3.323 2.675-6.333 6.029-7.369A5 5 0 0 1 10 1.667m0 1.3a3.7 3.7 0 1 0 .001 7.401A3.7 3.7 0 0 0 10 2.967",
};

/**
 * 一个入口。选中态是"图标变实 + 字变黑 + 底部一根朱砂短线"，
 * 不用色块铺底 —— 铺底会让整条侧栏看起来有十几个彩色按钮。
 */
function NavButton({ item, active }: { item: NavItem; active: boolean }) {
  const vb = `0 0 ${item.viewBox} ${item.viewBox}`;
  const { t, locale } = useLocale();
  const desc = locale === "zh" ? item.description : item.descriptionEn;

  return (
    <Link
      href={item.href}
      title={`${t(item.label)} — ${desc}`}
      aria-label={t(item.label)}
      aria-current={active ? "page" : undefined}
      className="key-press group relative flex w-[72px] flex-col items-center gap-2 py-2.5"
    >
      {/* hover 底：轻轻一层，只提示"这块能点" */}
      <span
        className={cn(
          "absolute inset-x-1.5 inset-y-0.5 rounded-[3px] transition-opacity duration-200",
          active
            ? "bg-secondary opacity-100"
            : "bg-secondary opacity-0 group-hover:opacity-70",
        )}
      />

      <motion.svg
        aria-hidden="true"
        viewBox={vb}
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
        className={cn(
          "relative h-[19px] w-[19px] transition-colors duration-200",
          active
            ? "text-accent"
            : "text-muted-foreground group-hover:text-foreground",
        )}
        whileTap={{ scale: 0.92 }}
        transition={{ type: "spring", stiffness: 420, damping: 24 }}
      >
        <path d={item.icon} />
      </motion.svg>

      <span
        className={cn(
          "relative text-[11.5px] leading-none transition-colors duration-200",
          active
            ? "font-medium text-foreground"
            : "text-muted-foreground group-hover:text-foreground/85",
        )}
      >
        {t(item.label)}
      </span>

      {active ? (
        <motion.span
          layoutId="rail-active"
          className="absolute -left-0.5 top-1/2 h-5 w-[2px] -translate-y-1/2 bg-accent text-accent-foreground"
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
        />
      ) : null}

      {/* 悬停说明：细边框小卡，不用阴影堆叠 */}
      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 translate-x-[-4px] whitespace-nowrap border border-border bg-popover px-2.5 py-1.5 text-[11.5px] text-foreground opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-hover:block">
        {desc}
      </span>
    </Link>
  );
}

function RailButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="key-press grid size-8 place-items-center text-muted-foreground hover:text-foreground"
    >
      {children}
    </button>
  );
}

function MobileBottomBar() {
  const pathname = usePathname();
  const { t } = useLocale();

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const items = TOP_NAV_ITEMS.filter((item) =>
    MOBILE_NAV_HREFS.includes(item.href),
  );

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
      aria-label="Main navigation"
    >
      {items.map((item) => {
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={t(item.label)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5",
              active ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${item.viewBox} ${item.viewBox}`}
              fill="currentColor"
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
            >
              <path d={item.icon} />
            </svg>
            <span className="max-w-full truncate text-[11px] leading-none">
              {t(item.label)}
            </span>
            {active ? (
              <span className="absolute inset-x-3 top-0 h-[2px] bg-accent text-accent-foreground" />
            ) : null}
          </Link>
        );
      })}

      <Link
        href={SETTINGS_ITEM.href}
        aria-label={t(SETTINGS_ITEM.label)}
        className={cn(
          "relative flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5",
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
          className="h-5 w-5"
        >
          <path d={SETTINGS_ITEM.icon} />
        </svg>
        <span className="max-w-full truncate text-[11px] leading-none">
          {t(SETTINGS_ITEM.label)}
        </span>
        {isActive(SETTINGS_ITEM.href) ? (
          <span className="absolute inset-x-3 top-0 h-[2px] bg-accent text-accent-foreground" />
        ) : null}
      </Link>
    </nav>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuth();
  const { t } = useLocale();

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const handleSignOut = async () => {
    await signOut();
    router.replace("/login");
  };

  const byHref = new Map(TOP_NAV_ITEMS.map((item) => [item.href, item]));

  return (
    <>
      <aside className="hidden h-screen w-[84px] flex-col items-center border-r border-border bg-card py-3 md:flex">
        <Link
          href="/home"
          title="Look"
          className="mb-2 flex h-8 items-center justify-center"
        >
          <LoomicLogo className="size-7 text-foreground" />
        </Link>

        {/* 新画布：侧栏里唯一一个实心块，因为它是最高频的入口 */}
        <Link
          href="/canvas"
          title={t("新建画布")}
          aria-label={t("新建画布")}
          className="key-press mb-2 grid size-8 place-items-center bg-foreground text-background hover:bg-accent hover:text-accent-foreground"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <path d="M8 2.5v11M2.5 8h11" strokeLinecap="square" />
          </svg>
        </Link>

        <RailButton
          onClick={() => window.dispatchEvent(new Event("look:palette"))}
          label={t("命令面板")}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <circle cx="9" cy="9" r="5.4" />
            <path d="M13.2 13.2 17 17" strokeLinecap="square" />
          </svg>
        </RailButton>

        {GROUPS.map((group) => (
          <div key={group.key} className="flex w-full flex-col items-center">
            <span className="my-2 h-px w-8 bg-border" />
            <span className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {t(group.zh)}
            </span>
            {group.items.map((href) => {
              const item = byHref.get(href);
              if (!item) return null;
              return (
                <NavButton
                  key={href}
                  item={item}
                  active={isActive(item.href)}
                />
              );
            })}
          </div>
        ))}

        <div className="flex-1" />

        <CreditBalance />

        <NavButton item={SETTINGS_ITEM} active={isActive(SETTINGS_ITEM.href)} />

        <RailButton onClick={handleSignOut} label={t("退出登录")}>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="size-4"
          >
            <path d="M3 4.5A2.5 2.5 0 0 1 5.5 2h5A2.5 2.5 0 0 1 13 4.5v1a.5.5 0 0 1-1 0v-1A1.5 1.5 0 0 0 10.5 3h-5A1.5 1.5 0 0 0 4 4.5v11A1.5 1.5 0 0 0 5.5 17h5a1.5 1.5 0 0 0 1.5-1.5v-1a.5.5 0 0 1 1 0v1A2.5 2.5 0 0 1 10.5 18h-5A2.5 2.5 0 0 1 3 15.5zm12.354-1.354a.5.5 0 0 0-.708.708L16.793 6H7.5a.5.5 0 0 0 0 1h9.293l-2.147 2.146a.5.5 0 0 0 .708.708l3-3a.5.5 0 0 0 0-.708z" />
          </svg>
        </RailButton>
      </aside>

      <MobileBottomBar />
    </>
  );
}
