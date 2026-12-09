"use client";

import { LoomicLogo } from "@/components/icons/loomic-logo";
import { buttonVariants } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { motion } from "framer-motion";
import Link from "next/link";

export function PricingNav({ local = false }: { local?: boolean }) {
  const { t } = useLocale();
  return (
    <motion.header
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.25, 0.46, 0.45, 0.94] }}
      className="fixed inset-x-0 top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur-lg"
    >
      <nav className="mx-auto flex h-14 max-w-7xl items-center justify-between px-6 py-3">
        <Link href="/" className="flex items-center gap-2">
          <LoomicLogo className="size-7 text-foreground" />
          <span className="text-base font-semibold tracking-tight">Look</span>
        </Link>

        <div className="flex items-center gap-2">
          {local ? (
            <Link href="/home" className={buttonVariants({ size: "sm" })}>
              {t("回到工作台")}
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                {t("登录")}
              </Link>
              <Link href="/register" className={buttonVariants({ size: "sm" })}>
                {t("免费开始")}
              </Link>
            </>
          )}
        </div>
      </nav>
    </motion.header>
  );
}
