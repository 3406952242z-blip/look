"use client";

import { useLocale } from "@/lib/i18n";
import { useCallback, useMemo, useState } from "react";

import type {
  HomeDiscoveryCase,
  HomeDiscoveryCategory,
  HomeDiscoverySelection,
} from "@/lib/home-discovery-seeds";
import { cn } from "@/lib/utils";

type HomeDiscoveryGalleryProps = {
  categories: HomeDiscoveryCategory[];
  onCaseSelect: (selection: HomeDiscoverySelection) => void;
};

type DiscoveryTabProps = {
  active: boolean;
  label: string;
  onClick: () => void;
};

function DiscoveryTab({ active, label, onClick }: DiscoveryTabProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3.5 py-2 text-[13px] transition-colors sm:px-3 sm:py-1.5 sm:text-sm",
        "min-h-10 sm:min-h-0",
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

function formatMetric(value: number): string {
  const { t } = useLocale();
  return new Intl.NumberFormat("zh-CN", {
    notation: value >= 1000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function HomeDiscoveryGallery({
  // locale-aware labels via t()
  categories,
  onCaseSelect,
}: HomeDiscoveryGalleryProps) {
  const { t } = useLocale();
  const [activeCategoryKey, setActiveCategoryKey] = useState<string>("all");

  const visibleCases = useMemo<
    Array<HomeDiscoveryCase & { categoryKey: string; categoryLabel: string }>
  >(() => {
    if (activeCategoryKey === "all") {
      return categories.flatMap((category) =>
        category.cases.map((item) => ({
          ...item,
          categoryKey: category.key,
          categoryLabel: category.label,
        })),
      );
    }

    const currentCategory = categories.find(
      (category) => category.key === activeCategoryKey,
    );

    if (!currentCategory) {
      return [];
    }

    return currentCategory.cases.map((item) => ({
      ...item,
      categoryKey: currentCategory.key,
      categoryLabel: currentCategory.label,
    }));
  }, [activeCategoryKey, categories]);

  if (categories.length === 0) {
    return null;
  }

  const handleCaseClick = (
    categoryKey: string,
    categoryLabel: string,
    item: HomeDiscoveryCase,
  ) => {
    const { sourceUrl: _sourceUrl, ...selectionCase } = item;
    onCaseSelect({
      ...selectionCase,
      categoryKey,
      categoryLabel,
    });
  };

  return (
    <section className="mt-14 w-full">
      <div className="mb-5 flex flex-col gap-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium text-foreground">
              {t("灵感发现")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(
                "点击卡片会把案例的完整提示词填进输入框，你可以直接改、补充细节或原样发送。",
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <DiscoveryTab
            active={activeCategoryKey === "all"}
            label={t("全部")}
            onClick={() => setActiveCategoryKey("all")}
          />
          {categories.map((category) => (
            <DiscoveryTab
              key={category.key}
              active={activeCategoryKey === category.key}
              label={t(category.label)}
              onClick={() => setActiveCategoryKey(category.key)}
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] sm:gap-5">
        {visibleCases.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.title}
            onClick={() =>
              handleCaseClick(item.categoryKey, item.categoryLabel, item)
            }
            className="press surface-card group overflow-hidden border border-border/70 bg-card"
          >
            <div className="relative aspect-[4/5] overflow-hidden bg-muted">
              <img
                src={item.coverImageUrl}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] will-change-transform group-hover:scale-[1.03]"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent p-4">
                <span className="inline-flex rounded-full bg-white/12 px-2 py-1 text-[11px] text-white/85 backdrop-blur-sm">
                  {item.categoryLabel}
                </span>
                <p className="mt-2 line-clamp-2 text-sm font-medium text-white">
                  {item.title}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <img
                    src={item.authorAvatarUrl}
                    alt=""
                    className="h-6 w-6 rounded-full object-cover"
                  />
                  <span className="truncate text-sm text-foreground">
                    {item.authorName}
                  </span>
                </div>
                <p className="mt-1 text-left text-xs text-muted-foreground">
                  {t("点击填入输入框，可自由修改")}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                <span>{formatMetric(item.viewCount)} 浏览</span>
                <span>{formatMetric(item.likeCount)} 赞</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
