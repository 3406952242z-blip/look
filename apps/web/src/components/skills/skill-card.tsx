"use client";

import { motion } from "framer-motion";
import {
  MoreHorizontal,
  ShieldCheck,
  Sparkles,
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
  design: "bg-[#F2EDE3] text-[#8A6A47]",
  generation: "bg-[#EAF0EE] text-[#4A6B60]",
  code: "bg-[#EAEDF2] text-[#4B5B75]",
  data: "bg-[#EFEBF2] text-[#66527A]",
  writing: "bg-[#F5EDE9] text-[#8B5E4C]",
  custom: "bg-muted text-muted-foreground",
};

const CATEGORY_LABEL_KEY: Record<SkillCategory, string> = {
  design: "设计",
  generation: "生成",
  code: "代码",
  data: "数据",
  writing: "写作",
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
  return (
    // 轨道视觉是 44x24，但触控区必须 44x44 —— 外面套一层 size-11，
    // 否则手机上这个开关只有 24px 高，点不中。
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "停用技能" : "启用技能"}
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
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-muted">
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
}

export function SkillCard({
  skill,
  onToggle,
  onClick,
  onUninstall,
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

        {/* Toggle: always visible on touch, hover-revealed on desktop */}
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
              <span className="shrink-0 tabular-nums">
                {usage >= 1000 ? `${(usage / 1000).toFixed(1)}k` : usage}
              </span>
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}
