"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { useSubscription } from "@/hooks/use-subscription";
import { useAuth } from "@/lib/auth-context";
import { createCheckout } from "@/lib/payments-api";
import { ApiApplicationError } from "@/lib/server-api";

import { useLocale } from "@/lib/i18n";

import { PricingCards } from "./components/pricing-cards";
import { PricingComparison } from "./components/pricing-comparison";
import { PricingCTA } from "./components/pricing-cta";
import type { BillingPeriod } from "./components/pricing-data";
import { PricingFAQ } from "./components/pricing-faq";
import { PricingHero } from "./components/pricing-hero";
import { PricingNav } from "./components/pricing-nav";
import { PricingToggle } from "./components/pricing-toggle";

function openLemonCheckout(url: string) {
  if (window.LemonSqueezy?.Url?.Open) {
    window.LemonSqueezy.Url.Open(url);
  } else {
    window.open(url, "_blank");
  }
}

export default function PricingPage() {
  const { t } = useLocale();
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("yearly");
  // 支付通道没开时，把后端说的原因原样显示出来，而不是让按钮看起来坏了
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const { session } = useAuth();
  const { subscription } = useSubscription();

  const handleCheckout = useCallback(
    async (plan: string, period: BillingPeriod) => {
      const token = session?.access_token;
      if (!token) {
        // Redirect unauthenticated users to login
        window.location.href = "/login?redirect=/pricing";
        return;
      }

      setCheckoutNotice(null);
      try {
        const { checkoutUrl } = await createCheckout(token, plan, period);
        openLemonCheckout(checkoutUrl);
      } catch (error) {
        // 以前这里没有 catch：没配支付密钥时后端 404，按钮点了毫无反应。
        if (
          error instanceof ApiApplicationError &&
          error.code === "checkout_unavailable"
        ) {
          setCheckoutNotice(error.message);
          return;
        }
        setCheckoutNotice(
          error instanceof ApiApplicationError
            ? error.message
            : "下单请求失败，请稍后再试。",
        );
      }
    },
    [session?.access_token],
  );

  const hasActiveSubscription =
    subscription?.plan && subscription.plan !== "free";

  /** 本地版（无支付后端）不展示任何订阅入口 */
  const isLocalVersion = subscription?.selfHosted === true;

  return (
    <div className="min-h-screen bg-background">
      <PricingNav />

      {checkoutNotice && (
        <div className="mx-auto mb-4 mt-4 flex max-w-2xl flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-foreground">{checkoutNotice}</span>
          <div className="flex shrink-0 items-center gap-3">
            <Link
              href="/home"
              className="font-medium text-foreground underline underline-offset-4"
            >
              {t("去兑换额度")}
            </Link>
            <button
              type="button"
              onClick={() => setCheckoutNotice(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              {t("关闭")}
            </button>
          </div>
        </div>
      )}

      <main>
        <PricingHero local={isLocalVersion} />

        {/* Manage subscription banner —— 本地版不摆订阅入口 */}
        {hasActiveSubscription && !isLocalVersion && (
          <div className="mx-auto mb-6 flex max-w-md items-center justify-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              {t("你当前使用的是")}{" "}
              <span className="font-medium text-foreground capitalize">
                {subscription.selfHosted === true ? t("本地版") : subscription.plan}
              </span>{" "}

              {t("方案")}
            </span>
            <Link
              href="/settings?tab=billing"
              className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
            >
              <Settings className="h-3.5 w-3.5" />
              {t("管理")}
            </Link>
          </div>
        )}

        {/* 本地版没有订阅可买：整块价格区收起来，只留一句说明 */}
        {isLocalVersion ? (
          <section className="px-6">
            <div className="mx-auto max-w-md rounded-2xl border bg-card px-6 py-8 text-center">
              <p className="text-lg font-semibold text-foreground">
                {t("本地版无需订阅")}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {t("所有功能都跑在你自己的电脑上，不受套餐限制。要接云模型时，在设置里填自己的 API Key。")}
              </p>
              <Link
                href="/settings?tab=providers"
                className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-foreground underline underline-offset-4"
              >
                {t("去填 API Key")}
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Billing toggle + cards */}
            <section className="px-6">
              <div className="mb-10 flex justify-center">
                <PricingToggle value={billingPeriod} onChange={setBillingPeriod} />
              </div>
              <PricingCards
                billingPeriod={billingPeriod}
                currentPlan={subscription?.plan ?? null}
                onCheckout={handleCheckout}
              />
            </section>

            {/* Feature comparison */}
            <div id="features">
              <PricingComparison />
            </div>
          </>
        )}

        {isLocalVersion ? (
          <section className="px-6 pb-24 pt-16 text-center">
            <p className="text-sm text-muted-foreground">
              {t("本地版不按套餐收费，也没有积分限制。")}
            </p>
          </section>
        ) : (
          <>
            <PricingFAQ />
            <PricingCTA />
          </>
        )}
      </main>
    </div>
  );
}
