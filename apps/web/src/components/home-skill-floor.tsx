"use client";

import type { SkillListItem } from "@loomic/shared";
import { motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useState } from "react";

import { resolveAssetUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";
import { useAuth } from "@/lib/auth-context";
import { fetchSkills } from "@/lib/server-api";
import { cn } from "@/lib/utils";

const FLOOR_LIMIT = 10;

/**
 * Skill floor on the home page.
 *
 * Reading order matters: a skill is the *starting point* of a session and a
 * project is what it leaves behind, so the floor sits above 最近项目. Skills
 * without a cover are skipped here — this row is a shop window, and an icon
 * plate would look like a placeholder.
 */
export function HomeSkillFloor() {
  const { t } = useLocale();
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const [skills, setSkills] = useState<SkillListItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!accessToken) return;
    fetchSkills(accessToken)
      .then((res) => {
        if (cancelled) return;
        const list = (res.skills ?? []).filter((s) => Boolean(s.coverUrl));
        setSkills(list.slice(0, FLOOR_LIMIT));
      })
      .catch(() => {
        if (!cancelled) setSkills([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  if (!skills || skills.length === 0) return null;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.42, duration: 0.4, ease: "easeOut" }}
      className="mt-12 w-full sm:mt-14 md:mt-20"
    >
      <header className="mb-3 flex items-center justify-between md:mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-foreground sm:text-xl">
            {t("设计技能")}
          </h2>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {t("点开一个，先说清要什么，再出图")}
          </span>
        </div>
        <Link
          href="/skills"
          className="flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          {t("查看全部")}
          <span className="flex size-6 -rotate-90 items-center justify-center">
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 13 8"
              className="h-[6px] w-[10px]"
            >
              <path stroke="currentColor" d="m1 .657 5.657 5.657L12.314.657" />
            </svg>
          </span>
        </Link>
      </header>

      <div className="relative">
      <div className="-mx-6 flex snap-x snap-mandatory gap-4 overflow-x-auto px-6 pb-2 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {skills.map((skill) => (
          <Link
            key={skill.id}
            href="/skills"
            className="group w-[220px] shrink-0 snap-start sm:w-[248px]"
          >
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveAssetUrl(skill.coverUrl) ?? undefined}
                alt=""
                loading="lazy"
                className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
              />
              <span
                className={cn(
                  "absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-foreground shadow-sm backdrop-blur",
                )}
              >
                {t(CATEGORY_LABEL_KEY[skill.category])}
              </span>
            </div>
            <div className="mt-2 px-0.5">
              <p className="line-clamp-1 text-[15px] font-semibold leading-6 text-foreground">
                {skill.name}
              </p>
              <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                {skill.description}
              </p>
            </div>
          </Link>
        ))}
      </div>
      {/* 右缘淡出：横向滚动露半张卡是提示，硬切一刀就只是被裁坏了 */}
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-16 bg-gradient-to-l from-background to-transparent sm:block" />
      </div>
    </motion.section>
  );
}

const CATEGORY_LABEL_KEY: Record<SkillListItem["category"], string> = {
  design: "设计",
  generation: "生成",
  code: "代码",
  data: "数据",
  writing: "写作",
  custom: "自定义",
};
