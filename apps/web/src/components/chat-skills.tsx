"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth-context";
import { fetchViewer } from "../lib/server-api";

import { useLocale } from "@/lib/i18n";
import type { SkillMentionItem } from "./canvas-image-picker";

/**
 * Starter prompts, used only when the workspace has no skills installed. These are
 * plain sentences that get typed into the composer; they carry no SKILL.md, so they
 * are a fallback rather than the main path.
 */
const FALLBACK_PROMPTS: { label: string; prompt: string }[] = [
  {
    label: "社媒轮播图",
    prompt: "帮我设计一组社交媒体轮播图，包含封面和多张内页，风格统一",
  },
  { label: "社交媒体", prompt: "帮我设计一张社交媒体海报，风格现代简洁" },
  { label: "Logo 与品牌", prompt: "帮我设计一个 Logo 和品牌视觉方案" },
  { label: "分镜故事板", prompt: "帮我创建一组分镜故事板，用于展示创意概念" },
];

/**
 * The library ships with directory-style slugs (brand-guidelines, beautiful-prose),
 * which are fine for the filesystem and terrible in a picker. Known skills get a
 * human name and a one-line intent; anything else is title-cased from its slug.
 */
const SKILL_ORDER = [
  "image-generation",
  "brand-identity",
  "brand-guidelines",
  "typography",
  "canvas-design",
  "theme-factory",
  "brainstorming",
  "beautiful-prose",
];

const SKILL_META: Record<string, { label: string; hint: string }> = {
  "image-generation": { label: "图像生成", hint: "构图、风格与生图参数" },
  "brand-identity": { label: "品牌识别", hint: "标志、色彩角色、字体系统" },
  "brand-guidelines": { label: "品牌规范", hint: "把品牌色与字体落到物料" },
  typography: { label: "字体排版", hint: "字阶、行距、对齐与节奏" },
  "canvas-design": { label: "画布设计", hint: "版式、留白与视觉层级" },
  "theme-factory": { label: "主题生成", hint: "成套配色与界面主题" },
  brainstorming: { label: "创意发散", hint: "先给方向，再收敛方案" },
  "beautiful-prose": { label: "文案精修", hint: "去掉套话，写得更准" },
};

/** Most-used families first; unknown skills keep their order at the end. */
export function sortSkills<T extends { slug: string }>(skills: T[]): T[] {
  return [...skills].sort(
    (a, b) =>
      (SKILL_ORDER.indexOf(a.slug) + 1 || 99) -
      (SKILL_ORDER.indexOf(b.slug) + 1 || 99),
  );
}

export function describeSkill(slug: string): { label: string; hint: string } {
  const known = SKILL_META[slug];
  if (known) return known;
  const label = slug
    .split(/[-_]/u)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
  return { label, hint: "按这个技能的流程创作" };
}

/** A short glyph per skill family, so the grid reads at a glance. */
function SkillIcon({ slug }: { slug: string }) {
  const common = {
    className: "h-4 w-4",
    viewBox: "0 0 24 24",
    fill: "none",
  } as const;
  const stroke = {
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
  };

  if (/brand|logo/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <path
          d="M12 3l2.6 5.6L21 9.6l-4.5 4.3 1.1 6.1L12 17l-5.6 3 1.1-6.1L3 9.6l6.4-1z"
          {...stroke}
        />
      </svg>
    );
  }
  if (/image|generat/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <rect x="3" y="4" width="18" height="16" rx="2.5" {...stroke} />
        <circle cx="8.5" cy="9.5" r="1.6" {...stroke} />
        <path d="M4 17l5-4 3 2.5L16 11l4 4" {...stroke} />
      </svg>
    );
  }
  if (/typo|font|type/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <path d="M5 19V6h14M12 6v13" {...stroke} />
      </svg>
    );
  }
  if (/theme|color|palette/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <circle cx="9" cy="9" r="5" {...stroke} />
        <circle cx="15" cy="15" r="5" {...stroke} />
      </svg>
    );
  }
  if (/canvas|design/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <rect x="3" y="4" width="18" height="14" rx="2" {...stroke} />
        <path d="M8 21h8M12 18v3" {...stroke} />
      </svg>
    );
  }
  if (/brainstorm|idea/iu.test(slug)) {
    return (
      <svg aria-hidden="true" {...common}>
        <path
          d="M9 3a4 4 0 00-4 4 3 3 0 00-1 5.8V17a4 4 0 004 4h1V3z"
          {...stroke}
        />
        <path
          d="M15 3a4 4 0 014 4 3 3 0 011 5.8V17a4 4 0 01-4 4h-1V3z"
          {...stroke}
        />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" {...common}>
      <path
        d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"
        {...stroke}
      />
    </svg>
  );
}

type ChatSkillsProps = {
  onSend: (text: string) => void;
  /** Skills installed in this workspace — each one carries a SKILL.md. */
  skills?: SkillMentionItem[];
  /** Attach the skill to the next message so the agent reads its instructions. */
  onPickSkill?: (skill: SkillMentionItem) => void;
  /** Slugs already attached, so the grid can show them as active. */
  activeSkillSlugs?: string[];
};

export function ChatSkills({
  onSend,
  skills = [],
  onPickSkill,
  activeSkillSlugs = [],
}: ChatSkillsProps) {
  const { t } = useLocale();
  const { user, session } = useAuth();
  const [displayName, setDisplayName] = useState<string | null>(null);

  // Use the profile display name (accurate) with sane fallbacks.
  useEffect(() => {
    let cancelled = false;
    const fallback =
      (user?.user_metadata?.full_name as string | undefined) ||
      user?.email?.split("@")[0] ||
      "创作者";
    if (!session?.access_token) {
      setDisplayName(fallback);
      return;
    }
    fetchViewer(session.access_token)
      .then((v) => {
        if (!cancelled) setDisplayName(v.profile.displayName || fallback);
      })
      .catch(() => {
        if (!cancelled) setDisplayName(fallback);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.access_token, user]);

  const userName = displayName ?? "创作者";

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 py-2">
      <div className="flex flex-col items-center gap-1.5 text-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card">
          <svg
            aria-hidden="true"
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
          >
            <path
              d="M4 15c2-6 5-9 8-9s5 2 5 5-2 5-4 5-3-1-3-3 1-3 3-3 4 1 5 4"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("你好")} {userName}
        </p>
        <p className="text-xl font-semibold tracking-wide text-foreground">
          {t("今天一起创作点什么？")}
        </p>
      </div>

      {skills.length > 0 ? (
        <div className="w-full max-w-[340px]">
          <p className="mb-1.5 px-0.5 text-xs font-medium tracking-wide text-muted-foreground">
            {t("技能 · 选中后 Agent 按它的流程执行")}
          </p>
          <div className="grid max-h-[196px] w-full grid-cols-2 gap-2 overflow-y-auto pr-0.5">
            {sortSkills(skills)
              .slice(0, 8)
              .map((skill) => {
                const active = activeSkillSlugs.includes(skill.slug);
                const meta = describeSkill(skill.slug);
                return (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => onPickSkill?.(skill)}
                    title={skill.description ?? meta.label}
                    className={`flex w-full flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      active
                        ? "border-foreground/30 bg-muted"
                        : "border-border bg-card hover:bg-muted active:bg-muted/80"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <SkillIcon slug={skill.slug} />
                      <span className="text-[13px] font-semibold text-foreground">
                        {meta.label}
                      </span>
                    </span>
                    <span className="line-clamp-2 w-full text-xs leading-snug text-muted-foreground">
                      {meta.hint}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      ) : (
        <div className="grid w-full max-w-[340px] grid-cols-2 gap-2">
          {FALLBACK_PROMPTS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onSend(preset.prompt)}
              className="flex w-full flex-col items-start gap-1 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition-colors hover:bg-muted active:bg-muted/80"
            >
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <SkillIcon slug={preset.label} />
                <span className="text-[13px] font-semibold text-foreground">
                  {preset.label}
                </span>
              </span>
              <span className="w-full truncate text-xs text-muted-foreground">
                {preset.prompt}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
