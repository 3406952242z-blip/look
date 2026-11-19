"use client";

import type { BrandKitAsset, BrandKitDetail } from "@loomic/shared";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "../../lib/auth-context";
import { fetchBrandKit, fetchBrandKits } from "../../lib/brand-kit-api";
import { useLocale } from "../../lib/i18n";
import { parseGuidance } from "../../lib/parse-brand-guidance";
import { ApiAuthError } from "../../lib/server-api";

/**
 * 品牌资产总览。
 *
 * 这里显示的每一项都必须来自数据库里真实存在的那条记录 —— 有就画出来，
 * 没有就明说「还没填」。上一版这里写死了五个色点，指向的是一组不存在的
 * 配色，用户填的东西在另一张表里，看着就像「我填了但没生效」。
 *
 * 色和字有一条兜底：品牌指引里写明的 #RRGGBB 与「字体：」，即使还没点
 * 「提取为资产」，这里也会显示出来（并标注来源），因为用户确实写了。
 */

function byType(assets: BrandKitAsset[], type: string): BrandKitAsset[] {
  return assets.filter((a) => a.asset_type === type);
}

/** 从指引文本里取「版式：…」「气质：…」这类整行 */
function guidanceLine(text: string | null, label: string): string | null {
  if (!text) return null;
  const m = text.match(new RegExp(`${label}\\s*[：:]\\s*([^\\n]+)`));
  return m?.[1]?.trim() ?? null;
}

interface CardProps {
  title: string;
  count: number;
  empty: string;
  source?: string | null;
  children: React.ReactNode;
}

function AssetCard({ title, count, empty, source, children }: CardProps) {
  const isEmpty = count === 0;
  return (
    <Link
      href="/brand-kit"
      className="group flex min-h-[168px] flex-col rounded-xl border bg-card p-4 transition-colors hover:border-muted-foreground/40"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <span className="text-xs tabular-nums text-muted-foreground">
          {isEmpty ? "空" : count}
        </span>
      </div>

      <div className="mt-3 flex flex-1 items-center">
        {isEmpty ? (
          <div className="flex h-12 w-full items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
            {empty}
          </div>
        ) : (
          children
        )}
      </div>

      {source ? (
        <p className="mt-2 text-[11px] leading-tight text-muted-foreground/80">{source}</p>
      ) : null}
    </Link>
  );
}

export function BrandAssetsGrid() {
  const { t } = useLocale();
  const { session } = useAuth();
  const tokenRef = useRef(session?.access_token);
  tokenRef.current = session?.access_token;

  const [kit, setKit] = useState<BrandKitDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const list = await fetchBrandKits(token);
      const kits = list.brandKits ?? [];
      const target = kits.find((k) => k.is_default) ?? kits[0];
      if (!target) {
        setKit(null);
        return;
      }
      setKit(await fetchBrandKit(token, target.id));
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      console.error("Failed to load brand kit:", err);
      setKit(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const assets = kit?.assets ?? [];

  const parsed = useMemo(() => parseGuidance(kit?.guidance_text ?? null), [kit]);

  const colors = byType(assets, "color");
  const fonts = byType(assets, "font");
  const logos = byType(assets, "logo");
  const images = byType(assets, "image");

  // 表里没有就用指引里写的，并标明来源
  const colorHexes = colors.length
    ? colors.map((c) => c.text_content ?? "").filter(Boolean)
    : parsed.colors.map((c) => c.hex);
  const colorFromGuidance = colors.length === 0 && parsed.colors.length > 0;

  const fontNames = fonts.length
    ? fonts.map((f) => f.display_name)
    : parsed.fonts.map((f) => `${f.role === "标题" ? "标题" : "正文"} ${f.name}`);
  const fontFromGuidance = fonts.length === 0 && parsed.fonts.length > 0;

  const layoutLine = guidanceLine(kit?.guidance_text ?? null, "版式");
  const moodLine = guidanceLine(kit?.guidance_text ?? null, "气质");

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t("正在读品牌套件…")}
      </div>
    );
  }

  if (!kit) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center">
        <p className="text-sm text-muted-foreground">{t("还没有品牌套件。")}</p>
        <Link
          href="/brand-kit"
          className="mt-3 inline-block rounded-lg border px-3 py-1.5 text-sm hover:border-muted-foreground/60"
        >
          {t("建一个")}
        </Link>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {t("当前套件")}
          <span className="ml-1.5 font-medium text-foreground">{kit.name}</span>
        </p>
        <Link
          href="/brand-kit"
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {t("去编辑")}
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <AssetCard
          title={t("配色")}
          count={colorHexes.length}
          empty={t("还没填颜色")}
          source={colorFromGuidance ? t("从品牌指引里读到的") : null}
        >
          <div className="flex flex-wrap gap-1.5">
            {colorHexes.slice(0, 8).map((hex) => (
              <span
                key={hex}
                title={hex}
                className="size-7 rounded-full ring-1 ring-inset ring-black/10"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </AssetCard>

        <AssetCard
          title={t("字体")}
          count={fontNames.length}
          empty={t("还没定字体")}
          source={fontFromGuidance ? t("从品牌指引里读到的") : null}
        >
          <div className="flex flex-col gap-1">
            <span className="text-[26px] font-semibold leading-none tracking-tight">Aa</span>
            <span className="line-clamp-2 text-xs text-muted-foreground">
              {fontNames.join(" · ")}
            </span>
          </div>
        </AssetCard>

        <AssetCard title={t("标志")} count={logos.length} empty={t("还没上传标志")}>
          <div className="flex flex-wrap items-center gap-2">
            {logos.slice(0, 3).map((l) =>
              l.file_url ? (
                // biome-ignore lint/performance/noImgElement: 签名 URL，Next/Image 无法优化
                <img
                  key={l.id}
                  src={l.file_url}
                  alt={l.display_name}
                  className="size-12 rounded-lg border object-contain p-1"
                />
              ) : (
                <span key={l.id} className="text-xs text-muted-foreground">
                  {l.display_name}
                </span>
              ),
            )}
          </div>
        </AssetCard>

        <AssetCard title={t("图片")} count={images.length} empty={t("还没上传图片")}>
          <div className="flex flex-wrap gap-1.5">
            {images.slice(0, 4).map((img) =>
              img.file_url ? (
                // biome-ignore lint/performance/noImgElement: 同上
                <img
                  key={img.id}
                  src={img.file_url}
                  alt={img.display_name}
                  className="size-12 rounded-lg border object-cover"
                />
              ) : (
                <span key={img.id} className="text-xs text-muted-foreground">
                  {img.display_name}
                </span>
              ),
            )}
          </div>
        </AssetCard>

        <AssetCard
          title={t("规范")}
          count={layoutLine ? 1 : 0}
          empty={t("还没写版式与留白")}
        >
          <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
            {layoutLine}
          </p>
        </AssetCard>

        <AssetCard title={t("语气")} count={moodLine ? 1 : 0} empty={t("还没定气质")}>
          <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{moodLine}</p>
        </AssetCard>
      </div>
    </section>
  );
}