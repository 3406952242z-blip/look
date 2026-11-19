"use client";

import { motion } from "framer-motion";
import {
  MoreHorizontal,
  ShieldCheck,
  Sparkles,
  Star,
  UserPen,
  Users,
} from "lucide-react";
import { useCallback, useState } from "react";

import type { SkillCategory, SkillListItem, SkillSource } from "@loomic/shared";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolveAssetUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Category tokens — one tint per category so cover-less skills still read apart
// ---------------------------------------------------------------------------

const CATEGORY_TINT: Record<SkillCategory, string> = {
  brand: "bg-[#F5EDE9] text-[#8B5E4C]",
  delivery: "bg-[#F2EDE3] text-[#8A6A47]",
  image: "bg-[#EAF0EE] text-[#4A6B60]",
  ui: "bg-[#EFEBF2] text-[#66527A]",
  tool: "bg-[#EAEDF2] text-[#4B5B75]",
  custom: "bg-muted text-muted-foreground",
};

/**
 * 使用量 / 收藏量共用同一个压缩口径。
 * 本地自用库这两个数字都从 0 起，所以卡片是「有才显示」，不是永远挂一个 0。
 */
const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export const CATEGORY_LABEL_KEY: Record<SkillCategory, string> = {
  brand: "品牌",
  delivery: "设计交付",
  image: "图像",
  ui: "界面",
  tool: "实用工具",
  custom: "自定义",
};

const SOURCE_CONFIG: Record<
  SkillSource,
  { label: string; icon: typeof ShieldCheck }
> = {
  system: { label: "官方", icon: ShieldCheck },
  community: { label: "社区", icon: Users },
  user: { label: "自定义", icon: UserPen },
};

// ---------------------------------------------------------------------------
// Toggle switch
// ---------------------------------------------------------------------------

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const { t } = useLocale();
  return (
    // 轨道视觉是 44x24，但触控区必须 44x44 —— 外面套一层 size-11，
    // 否则手机上这个开关只有 24px 高，点不中。
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={t(checked ? "停用技能" : "启用技能")}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="flex size-11 shrink-0 cursor-pointer items-center justify-center"
    >
      <span
        className={cn(
          "relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200",
          checked ? "bg-primary" : "bg-white/85 ring-1 ring-black/10",
        )}
      >
        <motion.span
          className="pointer-events-none block size-5 rounded-full bg-white shadow-sm"
          animate={{ x: checked ? 22 : 2 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
        />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Cover — image when present, tinted icon plate otherwise
// ---------------------------------------------------------------------------

function SkillCover({ skill }: { skill: SkillListItem }) {
  const [broken, setBroken] = useState(false);
  const showImage = Boolean(skill.coverUrl) && !broken;

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-border bg-muted">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolveAssetUrl(skill.coverUrl) ?? undefined}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <div
          className={cn(
            "flex size-full items-center justify-center",
            CATEGORY_TINT[skill.category],
          )}
        >
          <Sparkles className="size-8 opacity-60" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SkillCard
// ---------------------------------------------------------------------------

const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0 },
};

interface SkillCardProps {
  skill: SkillListItem;
  onToggle: (skillId: string, enabled: boolean) => void;
  onClick: (skill: SkillListItem) => void;
  onUninstall?: (skillId: string) => void;
  /** 未传则不渲染星标（比如首页楼层只要展示） */
  onToggleFavorite?: (skillId: string) => void;
}

export function SkillCard({
  skill,
  onToggle,
  onClick,
  onUninstall,
  onToggleFavorite,
}: SkillCardProps) {
  const { t } = useLocale();
  // SOURCE_CONFIG exhaustively covers all SkillSource values ("system" | "community" | "user")
  // Non-null assertion is safe: every possible SkillSource key is present in SOURCE_CONFIG.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const sourceEntry = (SOURCE_CONFIG[
    skill.source as keyof typeof SOURCE_CONFIG
  ] ?? SOURCE_CONFIG.system)!;
  const { label: sourceLabel } = sourceEntry;

  const handleToggle = useCallback(
    (next: boolean) => {
      onToggle(skill.id, next);
    },
    [onToggle, skill.id],
  );

  const usage = skill.usageCount ?? 0;
  const favorites = skill.favoriteCount ?? 0;

  return (
    <motion.div
      variants={cardVariants}
      layout
      onClick={() => onClick(skill)}
      className="group cursor-pointer"
    >
      {/* Cover */}
      <div className="relative">
        <SkillCover skill={skill} />

        <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-foreground shadow-sm backdrop-blur">
          {t(CATEGORY_LABEL_KEY[skill.category])}
        </span>

        {/* 封面上只留开关。星标曾经也堆在这角，两个尺寸/材质都不同的
            控件竖排在一起，怎么调间距都像没排好 —— 收藏是个人行为，
            归到下面信息行右端，那里天然是放轻量操作的位置。
            开关桌面端 hover 才露，手机上常驻（触屏没有 hover）。 */}
        <div className="absolute right-2 top-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <ToggleSwitch
            checked={skill.enabled ?? false}
            onChange={handleToggle}
          />
        </div>
      </div>

      {/* Text */}
      <div className="pt-2.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 text-[15px] font-semibold leading-6 text-foreground">
            {skill.name}
          </h3>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={t("更多操作")}
                  className="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted group-hover:opacity-100"
                  onClick={(e) => e.stopPropagation()}
                />
              }
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={4}>
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onClick(skill);
                }}
              >
                {t("查看详情")}
              </DropdownMenuItem>
              {skill.installed && onUninstall && (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUninstall(skill.id);
                  }}
                >
                  {t("卸载")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
          {skill.description}
        </p>

        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">
            {skill.author}
            {" · "}
            {sourceLabel}
          </span>
          {usage > 0 && (
            <>
              <span aria-hidden>·</span>
              <span className="shrink-0 tabular-nums">{compact(usage)}</span>
            </>
          )}
          {favorites > 0 && (
            <>
              <span aria-hidden>·</span>
              <span className="shrink-0 tabular-nums">{compact(favorites)}</span>
            </>
          )}
          {onToggleFavorite && (
            <button
              type="button"
              aria-label={skill.favorited ? t("取消收藏") : t("收藏")}
              aria-pressed={Boolean(skill.favorited)}
              title={skill.favorited ? t("取消收藏") : t("收藏")}
              className="-my-1.5 -mr-2 ml-auto flex size-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(skill.id);
              }}
            >
              <Star
                strokeWidth={2}
                className={cn(
                  "size-4",
                  skill.favorited
                    ? "fill-amber-400 text-amber-500"
                    : "text-muted-foreground",
                )}
              />
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
