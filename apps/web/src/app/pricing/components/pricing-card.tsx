"use client";

import Link from "next/link";

import { tTemplate, useLocale } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Crown, Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import type { BillingPeriod, PricingTier } from "./pricing-data";
import { cardReveal } from "./pricing-data";

interface PricingCardProps {
  tier: PricingTier;
  billingPeriod: BillingPeriod;
  index: number;
  currentPlan?: string | null | undefined;
  onCheckout?: (
    plan: string,
    billingPeriod: BillingPeriod,
  ) => Promise<void> | undefined;
}

export function PricingCard({
  tier,
  billingPeriod,
  index,
  currentPlan,
  onCheckout,
}: PricingCardProps) {
  const { t } = useLocale();
  const price =
    billingPeriod === "monthly" ? tier.monthlyPrice : tier.yearlyPrice;
  const isCurrentPlan = currentPlan === tier.id;
  const [loading, setLoading] = useState(false);

  async function handleCheckout() {
    // 免费档不走结算，直接去注册（以前这里也 return，但按钮没接任何跳转，
    // 于是"免费开始"是个样式正常、点了完全没反应的死按钮）。
    if (!onCheckout || tier.id === "free") return;
    setLoading(true);
    try {
      await onCheckout(tier.id, billingPeriod);
    } finally {
      setLoading(false);
    }
  }

  function renderCta() {
    if (isCurrentPlan) {
      return (
        <Button
          className="w-full cursor-default"
          size="lg"
          variant="outline"
          disabled
        >
          <Crown className="mr-1.5 h-4 w-4" />
          Current Plan
        </Button>
      );
    }

    const buttonContent = loading ? (
      <Loader2 className="h-4 w-4 animate-spin" />
    ) : (
      t(tier.cta)
    );

    if (tier.ctaVariant === "accent") {
      return (
        <Button
          className="w-full cursor-pointer"
          size="lg"
          disabled={loading}
          onClick={handleCheckout}
          style={{
            backgroundColor: "oklch(0.90 0.17 115)",
            color: "oklch(0.205 0 0)",
            borderColor: "oklch(0.90 0.17 115)",
          }}
        >
          {buttonContent}
        </Button>
      );
    }

    // 免费档是注册入口，付费档走结算。两边都必须有真实落点。
    if (tier.id === "free") {
      return (
        <Link href="/register" className="block w-full">
          <Button
            className="w-full cursor-pointer"
            size="lg"
            variant={tier.ctaVariant === "outline" ? "outline" : "default"}
          >
            {buttonContent}
          </Button>
        </Link>
      );
    }

    return (
      <Button
        className="w-full cursor-pointer"
        size="lg"
        variant={tier.ctaVariant === "outline" ? "outline" : "default"}
        disabled={loading}
        onClick={handleCheckout}
      >
        {buttonContent}
      </Button>
    );
  }

  return (
    <motion.div
      variants={cardReveal}
      custom={index}
      whileHover={{ y: -6 }}
      className={`bg-card relative flex flex-col rounded-2xl p-6 transition-shadow lg:p-8 ${
        tier.highlighted
          ? "shadow-card-hover z-10 scale-[1.02] border-2"
          : "shadow-card hover:shadow-card-hover border"
      }`}
      {...(tier.highlighted
        ? {
            style: {
              borderColor: "oklch(0.90 0.17 115)",
              boxShadow: "0 0 20px oklch(0.90 0.17 115 / 0.15)",
            },
          }
        : {})}
    >
      {/* Badge */}
      {tier.badge && (
        <span className="bg-accent text-accent-foreground absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap">
          {t(tier.badge)}
        </span>
      )}

      {/* Name */}
      <h3 className="text-foreground text-lg font-semibold">{t(tier.name)}</h3>

      {/* Description */}
      <p className="text-muted-foreground mt-1 text-sm">
        {t(tier.description)}
      </p>

      {/* Price */}
      <div className="mt-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${tier.id}-${billingPeriod}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex items-baseline gap-1"
          >
            <span className="text-foreground text-4xl font-bold">${price}</span>
            <span className="text-muted-foreground text-sm">/month</span>
          </motion.div>
        </AnimatePresence>
        {billingPeriod === "yearly" && tier.yearlyPrice > 0 && (
          <p className="text-muted-foreground mt-1 text-xs">Billed annually</p>
        )}
      </div>

      {/* Credit label */}
      <p className="text-muted-foreground mt-2 text-sm">
        {tTemplate(tier.creditLabel, t)}
      </p>

      {/* Divider */}
      <div className="bg-border my-5 h-px" />

      {/* Features */}
      <ul className="flex-1 space-y-2.5">
        {tier.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm">
            <Check className="text-foreground mt-0.5 size-4 shrink-0" />
            <span>{tTemplate(feature, t)}</span>
          </li>
        ))}
      </ul>

      {/* CTA */}
      <div className="mt-6">{renderCta()}</div>
    </motion.div>
  );
}
