"use client";

import { useLocale } from "@/lib/i18n";
import { motion } from "framer-motion";
import { fadeInUp } from "./pricing-data";

export function PricingHero({ local = false }: { local?: boolean }) {
  const { t } = useLocale();
  return (
    <section className="flex flex-col items-center px-6 pt-32 mb-14">
      <motion.span
        variants={fadeInUp}
        initial="hidden"
        animate="visible"
        custom={0}
        className="mb-4 inline-block rounded-full bg-accent/15 px-3.5 py-1 text-sm font-medium text-accent-foreground"
      >
        {local ? t("本地版") : t("定价方案")}
      </motion.span>

      <motion.h1
        variants={fadeInUp}
        initial="hidden"
        animate="visible"
        custom={1}
        className="max-w-2xl text-center text-4xl font-bold tracking-tight md:text-5xl"
      >
        {local ? t("不用买，额度没有上限") : t("为每一位创作者而定价")}
      </motion.h1>

      <motion.p
        variants={fadeInUp}
        initial="hidden"
        animate="visible"
        custom={2}
        className="mt-4 max-w-lg text-center text-lg text-muted-foreground"
      >
        {local
                  ? t("所有功能都跑在你自己的电脑上，不受套餐限制。要接云模型时，在设置里填自己的 API Key。")
                  : t("选择适合你的方案，从想法到作品只需几分钟")}
      </motion.p>
    </section>
  );
}
