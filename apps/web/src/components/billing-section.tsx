"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSubscription } from "@/hooks/use-subscription";
import { useLocale } from "@/lib/i18n";

export function BillingSection() {
  const { t } = useLocale();
  const { subscription, loading, error, cancel } = useSubscription();
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const handleCancel = useCallback(async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      await cancel();
      setCancelConfirmOpen(false);
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : "Failed to cancel subscription",
      );
    } finally {
      setCancelling(false);
    }
  }, [cancel]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("正在加载账单…")}
      </div>
    );
  }

  // Self-hosted unlimited-credits deployment: there is no subscription
    // service behind this page — show a friendly note instead of an error.
    // selfHosted 也要走这条分支：本地版的 /pricing 里没有任何可买的东西，
    // 留着「更改方案 / 取消订阅」等于在自家自用版里卖订阅。
    if (error || subscription?.selfHosted === true) {
    return (
      <div className="rounded-lg border bg-card p-6 text-sm">
        <p className="font-medium text-foreground">
          {t("自用版：积分无限，无需订阅。")}
        </p>
        <p className="mt-1 text-muted-foreground">
          {t("当前部署已关闭付费与订阅，所有模型可直接使用。")}
        </p>
      </div>
    );
  }

  const plan = subscription?.plan ?? "free";
  const isFree = plan === "free";
  const isCancelled = !!subscription?.canceledAt;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">{t("账单")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("管理你的订阅与账单信息。")}
        </p>
      </div>

      {/* Current plan card */}
      <div className="rounded-lg border p-5">
        <div className="flex items-center gap-2 mb-1">
          <Crown className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t("当前方案")}</span>
        </div>
        <p className="text-2xl font-bold capitalize">
                  {plan}
                </p>

        {subscription?.billingPeriod && (
          <p className="mt-1 text-sm text-muted-foreground capitalize">
            {subscription.billingPeriod === "yearly" ? t("按年计费") : t("按月计费")}
          </p>
        )}

        {subscription?.currentPeriodEnd && !isFree && (
          <p className="mt-1 text-sm text-muted-foreground">
            {isCancelled ? t("可用至") : t("下次扣费")}:{" "}
            <span className="font-medium text-foreground">
              {new Date(subscription.currentPeriodEnd).toLocaleDateString(
                undefined,
                { year: "numeric", month: "long", day: "numeric" },
              )}
            </span>
          </p>
        )}

        {isCancelled && (
          <div className="mt-3 flex items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t("订阅已取消，当前计费周期结束后失效。")}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-3">
        <Link href="/pricing">
          <Button variant="default" size="lg">
            <CreditCard className="mr-1.5 h-4 w-4" />
            {isFree ? t("升级方案") : t("更改方案")}
          </Button>
        </Link>

        {subscription?.customerPortalUrl && (
          <a
            href={subscription.customerPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button variant="outline" size="lg">
              <ExternalLink className="mr-1.5 h-4 w-4" />
              {t("管理账单")}
            </Button>
          </a>
        )}

        {!isFree && !isCancelled && (
          <Button
            variant="destructive"
            size="lg"
            onClick={() => setCancelConfirmOpen(true)}
          >
            {t("取消订阅")}
          </Button>
        )}
      </div>

      {/* Cancel confirmation dialog */}
      <AnimatePresence>
        {cancelConfirmOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-50 bg-black/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !cancelling && setCancelConfirmOpen(false)}
            />
            <motion.div
              className="fixed left-1/2 top-1/2 z-50 w-[400px] max-w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 shadow-lg"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
            >
              <h3 className="text-lg font-semibold">{t("确定取消订阅？")}</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {t("取消后当前计费周期内仍然可用，之后降回免费方案。")}
              </p>

              {cancelError && (
                <p className="mt-3 text-sm text-destructive">{cancelError}</p>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setCancelConfirmOpen(false)}
                  disabled={cancelling}
                >
                  {t("保留订阅")}
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleCancel}
                  disabled={cancelling}
                >
                  {cancelling ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : null}
                  {t("确认取消")}
                </Button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
