"use client";

// @credits-system — Sidebar credit balance widget with popover, animated counter, and daily claim

import { useCredits } from "@/hooks/use-credits";
import { useSubscription } from "@/hooks/use-subscription";
import { useLocale } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Gift, Plus, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RedeemCodeSection } from "./redeem-code-section";

// ── Animated number display ──────────────────────────────────

function AnimatedBalance({ value }: { value: number }) {
  const [displayed, setDisplayed] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev === value) return;

    const diff = value - prev;
    const steps = Math.min(Math.abs(diff), 20);
    const stepTime = Math.max(30, 400 / steps);
    let step = 0;

    const timer = setInterval(() => {
      step++;
      const progress = step / steps;
      // Ease-out curve
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(Math.round(prev + diff * eased));
      if (step >= steps) {
        clearInterval(timer);
        setDisplayed(value);
      }
    }, stepTime);

    return () => clearInterval(timer);
  }, [value]);

  return <span>{displayed.toLocaleString()}</span>;
}

// ── Plan badge color map ─────────────────────────────────────

const PLAN_COLORS: Record<string, string> = {
  free: "bg-muted text-muted-foreground",
  starter: "bg-muted text-muted-foreground",
  pro: "bg-primary/15 text-foreground",
  ultra: "bg-primary/20 text-primary-foreground",
  business: "bg-primary/20 text-primary-foreground",
};

// ── Compact badge label ──────────────────────────────────────

/** The self-use plan reports MAX_SAFE_INTEGER as "unlimited", which printed as
 * 9007199254740k in a 9px badge and pushed the rail out of shape. Mirror the header:
 * infinite reads as ∞, six figures get compact notation, everything else stays exact. */
function formatCompactBalance(value: number): string {
  if (!Number.isFinite(value) || value >= 1e15) return "∞";
  if (value > 9999) {
    return new Intl.NumberFormat("zh-CN", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  }
  return String(value);
}

// ── Main component ───────────────────────────────────────────

export function CreditBalance() {
  const { balance, plan, dailyClaimed, limits, loading, claimDaily, refresh } =
    useCredits();
  const { subscription } = useSubscription();
  // 本地版没有东西可买：/pricing 里一行价格都没有，留着「升级方案」等于
  // 在自己机器上卖订阅。
  const selfHosted = subscription?.selfHosted === true;
  const { t } = useLocale();

  const [open, setOpen] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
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

  // Position popover to the right of the sidebar button
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    setPopoverStyle({
      position: "fixed",
      bottom: window.innerHeight - rect.bottom - 4,
      left: rect.right + 12,
      zIndex: 9999,
    });
  }, [open]);

  const handleClaim = async () => {
    setClaiming(true);
    await claimDaily();
    setClaiming(false);
  };

  const isFree = plan === "free";
  const canClaim = isFree && !dailyClaimed;

  if (loading) {
    return (
      <div className="flex h-9 w-9 items-center justify-center">
        <div className="h-4 w-4 animate-pulse rounded-full bg-primary" />
      </div>
    );
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`${balance} credits`}
        className="relative flex h-9 w-9 flex-col items-center justify-center gap-0.5 rounded-full transition-colors hover:bg-muted"
      >
        <Sparkles className="h-4 w-4 text-muted-foreground" />
        <span className="text-xs font-medium leading-none text-muted-foreground tabular-nums">
          {formatCompactBalance(balance)}
        </span>

        {/* Pulsing claim indicator */}
        {canClaim && (
          <motion.span
            className="absolute -right-0.5 -top-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-primary"
            animate={{ scale: [1, 1.3, 1] }}
            transition={{ duration: 2, repeat: Infinity }}
          >
            <Plus className="h-2 w-2 text-primary-foreground" strokeWidth={3} />
          </motion.span>
        )}
      </button>

      {/* Popover */}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            <div ref={popoverRef} style={popoverStyle}>
              <motion.div
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.15, ease: "easeOut" }}
                className="w-64 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl"
              >
                {/* Balance section */}
                <div className="mb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-muted-foreground" />
                    <span className="text-2xl font-semibold tabular-nums text-foreground">
                      <AnimatedBalance value={balance} />
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t("可用额度")}
                  </p>
                </div>

                {/* Plan badge */}
                <div className="mb-3 flex items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${PLAN_COLORS[plan] ?? PLAN_COLORS.free}`}
                  >
                    {plan}
                  </span>
                  {limits && (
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

                {/* Divider */}
                <div className="mb-3 h-px bg-border" />

                {/* Claim daily button (free plan, unclaimed) */}
                {canClaim && (
                  <button
                    type="button"
                    onClick={handleClaim}
                    disabled={claiming}
                    className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                  >
                    {claiming ? (
                      <motion.div
                        className="h-4 w-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground"
                        animate={{ rotate: 360 }}
                        transition={{
                          duration: 0.6,
                          repeat: Infinity,
                          ease: "linear",
                        }}
                      />
                    ) : (
                      <Gift className="h-4 w-4" />
                    )}
                    {claiming ? t("领取中...") : t("领取每日额度")}
                  </button>
                )}

                {/* Already claimed indicator */}
                {isFree && dailyClaimed && (
                  <div className="mb-3 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground/70">
                    <Zap className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("今日额度已领取")}
                  </div>
                )}

                <RedeemCodeSection onRedeemed={refresh} />

                {/* Upgrade link */}
                {plan !== "business" && !selfHosted && (
                  <Link
                    href="/pricing"
                    onClick={() => setOpen(false)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
                  >
                    <span className="flex items-center gap-2">
                      <Zap className="h-4 w-4 text-muted-foreground" />
                      {t("升级套餐")}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                )}
              </motion.div>
            </div>
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
