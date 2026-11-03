import { PLAN_CONFIGS, type SubscriptionPlan } from "@loomic/shared";
import type { Variants } from "framer-motion";

// ---------------------------------------------------------------------------
// Look Pricing Data
// ---------------------------------------------------------------------------

export type BillingPeriod = "monthly" | "yearly";

export interface PricingTier {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number; // per month
  credits: number;
  creditLabel: string;
  badge?: string;
  highlighted?: boolean;
  features: string[];
  cta: string;
  ctaVariant: "default" | "accent" | "outline";
}

export interface FeatureCategory {
  name: string;
  features: FeatureRow[];
}

export interface FeatureRow {
  name: string;
  tiers: Record<string, string | boolean>;
}

export interface FAQItem {
  question: string;
  answer: string;
}

// ---------------------------------------------------------------------------
// Tiers
// ---------------------------------------------------------------------------

// 价格、积分、并发、分辨率全部从 PLAN_CONFIGS 派生。
// 这里只保留「文案」（名字、描述、CTA），数字一律不手写——
// 之前这张卡的价格和落地页各写一套，改一处就漂移一处。

const TIER_TEXT: Record<
  SubscriptionPlan,
  {
    name: string;
    nameEn: string;
    description: string;
    cta: string;
    ctaVariant: PricingTier["ctaVariant"];
    badge?: string;
    highlighted?: boolean;
  }
> = {
  free: {
    name: "Free",
    nameEn: "Free",
    description: "先用起来，不花钱",
    cta: "免费开始",
    ctaVariant: "outline",
  },
  starter: {
    name: "Starter",
    nameEn: "Starter",
    description: "偶尔出图，够用",
    cta: "选择 Starter",
    ctaVariant: "default",
  },
  pro: {
    name: "Pro",
    nameEn: "Pro",
    description: "天天出活的设计师",
    cta: "选择 Pro",
    ctaVariant: "accent",
    badge: "最受欢迎",
    highlighted: true,
  },
  ultra: {
    name: "Ultra",
    nameEn: "Ultra",
    description: "高产出工作室",
    cta: "选择 Ultra",
    ctaVariant: "default",
    badge: "最划算",
  },
  business: {
    name: "Business",
    nameEn: "Business",
    description: "规模化生产",
    cta: "选择 Business",
    ctaVariant: "outline",
  },
};

const TIER_ORDER: SubscriptionPlan[] = [
  "free",
  "starter",
  "pro",
  "ultra",
  "business",
];

/** 只列代码里真的生效的差异：积分、并发、图片分辨率、视频分辨率。 */
export function tierFeatureList(plan: SubscriptionPlan): string[] {
  const cfg = PLAN_CONFIGS[plan];
  const credits =
    cfg.monthlyCredits > 0
      ? `${cfg.monthlyCredits.toLocaleString("en-US")} 积分/月`
      : `每日 ${cfg.dailyCredits} 积分`;
  const imgRes =
    cfg.maxResolution === "ultra"
      ? "超高清图片"
      : cfg.maxResolution === "hd"
        ? "高清图片"
        : "标准图片";
  const out = [credits, `${cfg.maxConcurrentJobs} 个任务并行`, imgRes];
  if (cfg.maxVideoResolution === "1080p" || cfg.maxVideoResolution === "4k") {
    out.push(`视频 ${cfg.maxVideoResolution.toUpperCase()}`);
  }
  return out;
}

export const pricingTiers: PricingTier[] = TIER_ORDER.map((plan) => {
  const cfg = PLAN_CONFIGS[plan];
  const text = TIER_TEXT[plan];
  return {
    id: plan,
    name: text.name,
    nameEn: text.nameEn,
    description: text.description,
    monthlyPrice: cfg.monthlyPrice,
    yearlyPrice: cfg.yearlyPrice,
    credits: cfg.monthlyCredits || cfg.dailyCredits,
    creditLabel:
      cfg.monthlyCredits > 0
        ? `${cfg.monthlyCredits.toLocaleString("en-US")} 积分/月`
        : `${cfg.dailyCredits} 积分/天`,
    ...(text.badge ? { badge: text.badge } : {}),
    ...(text.highlighted ? { highlighted: text.highlighted } : {}),
    features: tierFeatureList(plan),
    cta: text.cta,
    ctaVariant: text.ctaVariant,
  };
});

// ---------------------------------------------------------------------------
// Feature Comparison
// ---------------------------------------------------------------------------

// 对比表只放「真的按 plan 生效」的行。
// 原来还有：图片/视频模型档位、充值折扣、项目数量、品牌套件、
// 团队席位、API 接入、文件存储——这些在业务代码里没有实现
// （maxProjects / maxBrandKits 零引用，也没有模型 gating、折扣和存储保留期），
// 写进对比表就是虚假宣传，等真做了再加回来。

const TIER_KEYS: SubscriptionPlan[] = [
  "free",
  "starter",
  "pro",
  "ultra",
  "business",
];

function row(
  name: string,
  value: (plan: SubscriptionPlan) => string | boolean,
): FeatureRow {
  const tiers: Record<string, string | boolean> = {};
  for (const plan of TIER_KEYS) tiers[plan] = value(plan);
  return { name, tiers };
}

export const featureCategories: FeatureCategory[] = [
  {
    name: "创作能力",
    features: [
      row("最高图片分辨率", (p) => {
        const r = PLAN_CONFIGS[p].maxResolution;
        return r === "ultra" ? "超高清" : r === "hd" ? "高清" : "标准";
      }),
      row("最高视频分辨率", (p) =>
        PLAN_CONFIGS[p].maxVideoResolution.toUpperCase(),
      ),
      row("并发任务", (p) => String(PLAN_CONFIGS[p].maxConcurrentJobs)),
    ],
  },
  {
    name: "积分与用量",
    features: [
      row("每月积分", (p) => {
        const c = PLAN_CONFIGS[p];
        return c.monthlyCredits > 0
          ? c.monthlyCredits.toLocaleString("en-US")
          : "0（按日领取）";
      }),
      row("每日领取", (p) => {
        const d = PLAN_CONFIGS[p].dailyCredits;
        return d > 0 ? `${d} 积分` : false;
      }),
    ],
  },
];

// ---------------------------------------------------------------------------
// FAQ
// ---------------------------------------------------------------------------

// FAQ 只答「现在就能兑现」的。原来那 7 条里：Stripe/支付宝、团队席位、
// 7 天退款、按比例补差价——全都没实现，属于对用户的承诺，不能留着。

export const faqItems: FAQItem[] = [
  {
    question: "积分是怎么扣的？",
    answer:
      "按模型和档位扣。图片大致 4–40 积分一张（标准档便宜、超清档最贵，模型之间也不同）；视频按秒计费。每次生成前会先给出报价，你能看到这一单要花多少再决定。",
  },
  {
    question: "积分会累积到下个月吗？",
    answer:
      "免费档的每日额度当天有效，第二天重新领取；订阅积分按月发放。用兑换码充进来的积分进的是账户余额，不会过期。",
  },
  {
    question: "怎么付款？",
    answer:
      "目前开通的是兑换码：转账后拿到一串 16 位码，在应用里「额度 → 我有兑换码」输入即可到账。在线支付（Lemon Squeezy）需要部署方先配置商户密钥才会启用，没配的时候点升级按钮会直接告诉你原因，不会假装在下单。",
  },
  {
    question: "可以升级或降级吗？",
    answer:
      "目前没有自助订阅变更。需要更高额度时，用兑换码充值即可；要改套餐请通过你购买时的渠道联系运营方。",
  },
  {
    question: "余额不足会怎样？",
    answer:
      "生成会被拦下并提示余额不足，不会先扣钱再失败，也不会偷偷降级成便宜模型。",
  },
  {
    question: "我的作品和数据存在哪里？",
    answer:
      "存在这套部署自己连接的 Supabase 里，具体存了什么、发往哪些模型供应商，写在「隐私说明」页。",
  },
];

// ---------------------------------------------------------------------------
// Animation variants (shared across pricing components)
// ---------------------------------------------------------------------------

export const fadeInUp = {
  hidden: { opacity: 0, y: 24 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: i * 0.08,
      duration: 0.6,
      ease: [0.25, 0.46, 0.45, 0.94] as const,
    },
  }),
};

export const staggerContainer = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.07, delayChildren: 0.15 },
  },
};

export const cardReveal: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.96 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.5, ease: [0.25, 0.46, 0.45, 0.94] },
  },
};

export const scaleIn = {
  hidden: { opacity: 0, scale: 0.9 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.4, ease: "easeOut" as const },
  },
};
