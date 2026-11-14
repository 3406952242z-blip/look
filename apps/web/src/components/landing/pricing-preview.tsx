"use client";

import { StaggerContainer, scaleUp } from "@/components/landing/motion";
import { SectionHeader } from "@/components/landing/section-header";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PLAN_CONFIGS, type SubscriptionPlan } from "@loomic/shared";
import { motion } from "framer-motion";
import { Check, Sparkles } from "lucide-react";
import Link from "next/link";

// ---------------------------------------------------------------------------
// Pricing plan data
// Keyframe `landing-border-shift` is defined in globals.css
// ---------------------------------------------------------------------------

interface PricingPlan {
  name: string;
  badge?: string;
  price: string;
  period: string;
  features: string[];
  cta: string;
  /** 没有 href 的 CTA 就是死按钮——三个主转化入口曾经全是 */
  href?: string;
  highlighted: boolean;
}

// 价格与额度一律从 PLAN_CONFIGS 派生 —— 落地页、/pricing、服务端扣费
// 共用同一份事实。之前这里手写 ¥0/¥99/¥299，和 /pricing 的 $0/$9/$29/$79/$199
// 完全对不上，用户一眼就能看出来。
//
// 功能点只写「代码里真的生效」的：积分、并发、分辨率、视频规格。
// maxProjects / maxBrandKits 现已由 server/src/features/credits/plan-limits.ts 强制执行；
// watermark 永久 false（产品决定：生图一律无水印），不作为卖点。
// 写上去就是虚假宣传，等真做了再补回来。

type T = (zh: string) => string;

function creditsLine(plan: SubscriptionPlan, t: T): string {
  const cfg = PLAN_CONFIGS[plan];
  if (cfg.monthlyCredits > 0) {
    return t("{n} 积分/月").replace(
      "{n}",
      cfg.monthlyCredits.toLocaleString("en-US"),
    );
  }
  return t("{n} 积分/天").replace("{n}", String(cfg.dailyCredits));
}

function featuresFor(plan: SubscriptionPlan, t: T): string[] {
  const cfg = PLAN_CONFIGS[plan];
  const res =
    cfg.maxResolution === "ultra"
      ? "超高清分辨率"
      : cfg.maxResolution === "hd"
        ? "高清分辨率"
        : "标准分辨率";
  return [
    creditsLine(plan, t),
    t("{n} 个并行任务").replace("{n}", String(cfg.maxConcurrentJobs)),
    `${t(res)} · ${t("视频")} ${cfg.maxVideoResolution.toUpperCase()}`,
    plan === "free" ? t("每天自动领取额度") : t("额度过期不累计，按月重置"),
  ];
}

const PLAN_ORDER: SubscriptionPlan[] = ["free", "starter", "pro", "ultra"];

const PLAN_META: Record<
  string,
  { name: string; badge?: string; cta: string; href: string }
> = {
  free: { name: "免费版", cta: "免费开始", href: "/register" },
  starter: { name: "入门版", cta: "选择入门版", href: "/pricing" },
  pro: {
    name: "专业版",
    badge: "最受欢迎",
    cta: "选择专业版",
    href: "/pricing",
  },
  ultra: { name: "旗舰版", cta: "选择旗舰版", href: "/pricing" },
};

function plansFor(t: T): PricingPlan[] {
  return PLAN_ORDER.map((plan) => {
    const cfg = PLAN_CONFIGS[plan];
    const meta = PLAN_META[plan] ?? {
      name: plan,
      cta: "查看",
      href: "/pricing",
    };
    return {
      name: meta.name,
      // exactOptionalPropertyTypes 下不能给 undefined，用条件展开
      ...(meta.badge ? { badge: meta.badge } : {}),
      // 与 /pricing 一致：展示年付折算价（$），货币单位写在 period 里
      price: `$${cfg.yearlyPrice}`,
      period: cfg.yearlyPrice === 0 ? "永久免费" : "/ 月（年付）",
      features: featuresFor(plan, t),
      cta: meta.cta,
      href: meta.href,
      highlighted: plan === "pro",
    };
  });
}

// ---------------------------------------------------------------------------
// PricingCard
// ---------------------------------------------------------------------------

function PricingCard({ plan }: { plan: PricingPlan }) {
  const { t } = useLocale();
  return (
    <motion.div
      variants={scaleUp}
      className={cn(
        "relative flex flex-col rounded-2xl border p-6 md:p-8 bg-card",
        "hover:-translate-y-1 transition-transform duration-300",
        plan.highlighted
          ? "border-2 md:-translate-y-2 shadow-xl hover:md:-translate-y-3"
          : "border-border",
      )}
      style={
        plan.highlighted
          ? {
              animation: "landing-border-shift 4s ease-in-out infinite",
              boxShadow: "0 0 32px 0 oklch(0.90 0.17 115 / 0.12)",
            }
          : {}
      }
    >
      {/* Badge */}
      {plan.badge && (
        <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
          <span
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold"
            style={{
              background: "oklch(0.90 0.17 115)",
              color: "oklch(0.2 0 0)",
            }}
          >
            <Sparkles className="size-3" />
            {t(plan.badge)}
          </span>
        </div>
      )}

      {/* Plan name */}
      <p className="text-lg font-semibold text-foreground">{t(plan.name)}</p>

      {/* Price */}
      <div className="mt-4">
        <span className="text-4xl font-bold text-foreground tabular-nums">
          {plan.price}
        </span>
        <span className="ml-2 text-sm text-muted-foreground">
          {t(plan.period)}
        </span>
      </div>

      {/* Features */}
      <ul className="space-y-3 mt-6 flex-1">
        {plan.features.map((feature) => (
          <li key={t(feature)} className="flex items-center gap-3">
            <div
              className="size-5 rounded-full flex items-center justify-center shrink-0"
              style={{
                background: "oklch(0.90 0.17 115 / 0.15)",
              }}
            >
              <Check
                className="size-3 shrink-0"
                style={{ color: "oklch(0.65 0.17 115)" }}
              />
            </div>
            <span className="text-sm text-muted-foreground">{t(feature)}</span>
          </li>
        ))}
      </ul>

      {/* CTA */}
      <div className="mt-8">
        {plan.highlighted ? (
          <Link
            href={plan.href ?? "/pricing"}
            className={cn(
              "flex w-full items-center justify-center rounded-lg py-2.5 text-sm font-medium transition-all duration-200",
              "hover:scale-[1.02] active:scale-[0.98]",
            )}
            style={{
              background: "oklch(0.90 0.17 115)",
              color: "oklch(0.2 0 0)",
            }}
          >
            {t(plan.cta)}
          </Link>
        ) : (
          <Link href={plan.href ?? "/pricing"} className="block w-full">
            <Button variant="outline" className="w-full">
              {t(plan.cta)}
            </Button>
          </Link>
        )}
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// PricingPreview
// ---------------------------------------------------------------------------

export function PricingPreview() {
  const { t } = useLocale();
  return (
    <section id="pricing" className="py-24 md:py-32 relative overflow-hidden">
      {/* Subtle dots grid background */}
      <div
        className="absolute inset-0 opacity-[0.035] pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(circle, oklch(0.556 0 0) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      <div className="relative max-w-5xl mx-auto px-4">
        <div className="mb-14 md:mb-20">
          <SectionHeader
            title={t("选择你的计划")}
            subtitle={t("灵活定价，按需选择")}
          />
        </div>

        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 md:gap-6 items-start">
          {plansFor(t).map((plan) => (
            <PricingCard key={plan.name} plan={plan} />
          ))}
        </StaggerContainer>
      </div>
    </section>
  );
}
