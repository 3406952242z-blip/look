"use client";

import { useLocale } from "@/lib/i18n";
import {
  INSPIRATION_CARDS,
  INSPIRATION_CATEGORIES,
  type InspirationCard,
} from "@/lib/inspiration-library";
import { useMemo, useState } from "react";

/**
 * 工作台内的灵感库。
 *
 * 以前这里直接复用公开的 /explore（社区案例页）：本地版没有社区数据，
 * 打开就只有 2 条技能、0 件作品 —— 等于一个空页面。灵感必须自带内容，
 * 且每张卡都要能一键变成一次真实生成，所以"用它开始"把提示词塞给首页输入框。
 */
export default function DiscoverPage() {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("全部");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INSPIRATION_CARDS.filter((card) => {
      if (category !== "全部" && card.category !== category) return false;
      if (!q) return true;
      return (
        card.title.toLowerCase().includes(q) ||
        card.prompt.toLowerCase().includes(q) ||
        card.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  const startWith = (card: InspirationCard) => {
    try {
      sessionStorage.setItem("look:seed-prompt", card.prompt);
    } catch {
      /* 隐私模式下写不进去就只是不带预填 */
    }
    // 用整页跳转而不是 router.push：在这个外壳里 push 到 /home 会被拦回原页，
    // 整页跳转慢一点但一定落地，且 sessionStorage 同源有效。
    window.location.assign("/home");
  };

  const copy = async (card: InspirationCard) => {
    try {
      await navigator.clipboard.writeText(card.prompt);
      setCopiedId(card.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-6 py-10 sm:px-10 sm:py-12">
      <header className="mb-8">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Inspiration library
        </p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
          {t("灵感库")}
        </h1>
        <p className="mt-3 max-w-[70ch] text-[15px] leading-7 text-muted-foreground">
          {t(
            "挑一张卡直接开工：提示词已经写具体了，进来就能出图，也可以改几个字变成你自己的版式。",
          )}
        </p>
      </header>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("搜灵感：海报、Logo、包装、社媒…")}
          className="h-11 w-full rounded-xl border border-border bg-card px-4 text-sm outline-none transition-colors focus:border-foreground/40 sm:max-w-md"
        />
        <span className="text-sm text-muted-foreground">
          {t("共")} {cards.length} {t("张")}
        </span>
      </div>

      <div className="mb-8 flex flex-wrap gap-2">
        {["全部", ...INSPIRATION_CATEGORIES].map((item) => {
          const active = category === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`h-9 rounded-full border px-4 text-sm transition-colors ${
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground/70 hover:border-foreground/30"
              }`}
            >
              {item === "全部" ? t("全部") : item}
            </button>
          );
        })}
      </div>

      {cards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-20 text-center text-sm text-muted-foreground">
          {t("没有匹配的灵感，换个词试试。")}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {cards.map((card) => (
            <article
              key={card.id}
              className="group flex flex-col rounded-[14px] border border-border bg-card p-5 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
                  {card.category}
                </span>
                <span className="text-[11px] text-muted-foreground">{card.hint}</span>
              </div>
              <h2 className="mb-2 text-base font-medium leading-6 text-foreground">
                {card.title}
              </h2>
              <p className="mb-5 line-clamp-4 flex-1 text-[13px] leading-6 text-muted-foreground">
                {card.prompt}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => startWith(card)}
                  className="h-10 flex-1 rounded-xl bg-foreground text-sm font-medium text-background transition-opacity hover:opacity-90"
                >
                  {t("用它开始")}
                </button>
                <button
                  type="button"
                  onClick={() => copy(card)}
                  className="h-10 rounded-xl border border-border px-3 text-sm text-foreground/70 transition-colors hover:border-foreground/30"
                >
                  {copiedId === card.id ? t("已复制") : t("复制提示词")}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
