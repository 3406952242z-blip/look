"use client";

// @credits-system — Header button showing credit balance + upgrade CTA (Lovart style)

import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Gift, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useCredits } from "@/hooks/use-credits";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { RedeemCodeSection } from "./redeem-code-section";

// ── Plan badge color map ─────────────────────────────────────

const PLAN_COLORS: Record<string, string> = {
  free: "bg-secondary text-secondary-foreground",
  starter: "bg-primary text-primary-foreground",
  pro: "bg-primary text-primary-foreground",
  ultra: "bg-primary text-primary-foreground",
  business: "bg-primary text-primary-foreground",
};

// ── Main component ───────────────────────────────────────────

/** Unlimited-scale balances (MAX_SAFE_INTEGER) render as ∞; large values
 * use zh-CN compact notation so the header pill stays one short token. */
function formatBalance(n: number): string {
  if (!Number.isFinite(n) || n >= 1e15) return "∞";
  if (Math.abs(n) >= 1e6) {
    return new Intl.NumberFormat("zh-CN", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);
  }
  return n.toLocaleString();
}

export function CreditHeaderButton() {
  const { user } = useAuth();
  const { balance, plan, dailyClaimed, limits, loading, claimDaily, refresh } =
    useCredits();
  const { t } = useLocale();

  const [open, setOpen] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const btnRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  // Position popover below button
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    setPopoverStyle({
      position: "fixed",
      top: rect.bottom + 8,
      right: window.innerWidth - rect.right,
      zIndex: 9999,
    });
  }, [open]);

  const handleClaim = async () => {
    setClaiming(true);
    await claimDaily();
    setClaiming(false);
  };

  const isFree = plan === "free";
  // 本地版：额度是 MAX_SAFE_INTEGER 量级，没有订阅、也没有可卖的东西。
  // 这种情况下不摆档位名、不摆"每月额度"，免得人以为自己在某个付费挡位上。
  const isLocalUnlimited = Number.isFinite(balance) && balance >= 1e15;
  const canClaim = isFree && !dailyClaimed;
  const avatarUrl = user?.user_metadata?.avatar_url as string | undefined;
  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ??
    user?.email?.split("@")[0] ??
    "User";

  if (loading) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-8 w-20 animate-pulse rounded-full bg-muted" />
      </div>
    );
  }

  return (
    <>
      <div ref={btnRef} className="flex items-center gap-2">
        {/* Credit balance button */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-10 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-medium tabular-nums text-foreground transition-colors hover:bg-accent sm:h-8"
        >
          <Zap className="h-3 w-3 text-muted-foreground fill-muted-foreground" />
          <span>{formatBalance(balance)}</span>
        </button>

        {/* User avatar */}
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={displayName}
            className="h-8 w-8 rounded-full border border-border object-cover"
          />
        ) : (
          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-muted text-xs font-medium text-muted-foreground">
            {displayName.charAt(0).toUpperCase()}
          </div>
        )}
      </div>

      {/* Popover */}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            <div ref={popoverRef} style={popoverStyle}>
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15, ease: "easeOut" }}
                className="w-72 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-lg"
              >
                {/* Plan badge + balance */}
                <div className="mb-3 flex items-center justify-between">
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${PLAN_COLORS[plan] ?? PLAN_COLORS.free}`}
                  >
                    {isLocalUnlimited ? t("本地版") : plan}
                  </span>
                  {limits && !isLocalUnlimited && (
                    <span className="text-xs text-muted-foreground">
                      {isFree
                        ? t("{n}/天").replace(
                            "{n}",
                            String(limits.dailyCredits),
                          )
                        : t("{n}/月").replace(
                            "{n}",
                            limits.monthlyCredits.toLocaleString(),
                          )}
                    </span>
                  )}
                </div>

                {/* Balance */}
                <div className="mb-3 flex items-center gap-2">
                  <Zap className="h-5 w-5 text-muted-foreground" />
                  <span className="text-2xl font-semibold tabular-nums text-foreground">
                    {formatBalance(balance)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("额度")}
                  </span>
                </div>

                <div className="mb-3 h-px bg-border" />

                {/* Claim daily (free plan, unclaimed) */}
                {canClaim && (
                  <button
                    type="button"
                    onClick={handleClaim}
                    disabled={claiming}
                    className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-success px-3 py-2 text-sm font-medium text-success-foreground transition-colors hover:bg-success/90 disabled:opacity-50"
                  >
                    {claiming ? (
                      <motion.div
                        className="h-4 w-4 rounded-full border-2 border-success-foreground/30 border-t-success-foreground"
                        animate={{ rotate: 360 }}
                        transition={{
                          duration: 0.6,
                          repeat: Number.POSITIVE_INFINITY,
                          ease: "linear",
                        }}
                      />
                    ) : (
                      <Gift className="h-4 w-4" />
                    )}
                    {claiming ? t("领取中...") : t("领取每日额度")}
                  </button>
                )}

                {/* Already claimed */}
                {isFree && dailyClaimed && (
                  <div className="mb-3 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                    <Zap className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("今日额度已领取")}
                  </div>
                )}

                <RedeemCodeSection onRedeemed={refresh} />

                {/* Usage details link */}
                <Link
                  href="/settings?tab=usage"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
                >
                  <span>{t("详细用量")}</span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              </motion.div>
            </div>
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
