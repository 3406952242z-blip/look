"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { Download, Loader2 } from "lucide-react";
import { useState } from "react";

/**
 * 电商多尺寸导出。
 *
 * 一张主图要上淘宝、抖音、小红书、公众号，每个平台尺寸都不一样，而且都要求
 * "主体不变形、留白均匀"。这里用 contain 摆放而不是裁切 —— 裁切会切掉主体，
 * 电商图最忌讳这个。
 */

const PLATFORMS = [
  { key: "tmall", label: "淘宝 / 天猫主图", w: 800, h: 800 },
  { key: "jd", label: "京东主图", w: 800, h: 800 },
  { key: "douyin", label: "抖音商品", w: 1080, h: 1440 },
  { key: "xiaohongshu", label: "小红书", w: 1242, h: 1660 },
  { key: "moment", label: "朋友圈 / 公众号", w: 1080, h: 1080 },
  { key: "a4", label: "A4 印刷 300dpi", w: 2480, h: 3508 },
] as const;

export function MultiSizeTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const [picked, setPicked] = useState<string[]>([
    "tmall",
    "douyin",
    "xiaohongshu",
  ]);
  const [padding, setPadding] = useState(0.06);
  const [bg, setBg] = useState("#ffffff");
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);

  function toggle(key: string) {
    setPicked((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function renderOne(w: number, h: number): Promise<Blob | null> {
    return new Promise((resolve) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      if (!transparent) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
      const innerW = w * (1 - padding * 2);
      const innerH = h * (1 - padding * 2);
      const scale = Math.min(
        innerW / img.naturalWidth,
        innerH / img.naturalHeight,
      );
      const dw = Math.round(img.naturalWidth * scale);
      const dh = Math.round(img.naturalHeight * scale);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        img,
        Math.round((w - dw) / 2),
        Math.round((h - dh) / 2),
        dw,
        dh,
      );
      canvas.toBlob(
        (b) => resolve(b),
        transparent ? "image/png" : "image/jpeg",
        0.92,
      );
    });
  }

  async function exportAll() {
    setBusy(true);
    setDone([]);
    const made: string[] = [];
    for (const key of picked) {
      const p = PLATFORMS.find((x) => x.key === key);
      if (!p) continue;
      const blob = await renderOne(p.w, p.h);
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `look-${p.key}-${p.w}x${p.h}.${transparent ? "png" : "jpg"}`;
      a.click();
      // 立刻 revoke 会让部分浏览器拿到写了一半的 blob，延迟几秒再回收
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      made.push(`${p.label} ${p.w}×${p.h}`);
      // 连续触发下载要给浏览器一点间隙，否则只保存最后一张
      await new Promise((r) => setTimeout(r, 350));
    }
    setDone(made);
    setBusy(false);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          {PLATFORMS.map((p) => {
            const on = picked.includes(p.key);
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => toggle(p.key)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  on
                    ? "border-foreground bg-muted"
                    : "border-border hover:border-foreground/30"
                }`}
              >
                <span>
                  <span className="block text-[13px] font-medium">
                    {t(p.label)}
                  </span>
                  <span className="block font-mono text-[11px] text-muted-foreground">
                    {p.w} × {p.h}
                  </span>
                </span>
                <span
                  className={`size-3.5 rounded-full border ${
                    on ? "border-foreground bg-foreground" : "border-border"
                  }`}
                />
              </button>
            );
          })}
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t("等比摆放，不裁切主体；要满屏可先自己裁好再进来。")}
        </p>
      </div>

      <div className="space-y-5">
        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("四周留白")} · {Math.round(padding * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={20}
            value={Math.round(padding * 100)}
            onChange={(e) => setPadding(Number(e.target.value) / 100)}
            className="w-full"
          />
        </label>

        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("底色")}
          </span>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={bg}
              onChange={(e) => setBg(e.target.value)}
              disabled={transparent}
              className="h-9 flex-1 cursor-pointer rounded-md border border-border bg-background disabled:opacity-40"
            />
            <button
              type="button"
              onClick={() => setTransparent((v) => !v)}
              className={`h-9 rounded-md border px-3 text-[11px] transition-colors ${
                transparent
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-foreground/70"
              }`}
            >
              {t("透明")}
            </button>
          </div>
        </div>

        <Button
          className="w-full"
          onClick={() => void exportAll()}
          disabled={busy || picked.length === 0}
        >
          {busy ? (
            <Loader2 className="mr-2 size-4 animate-spin" />
          ) : (
            <Download className="mr-2 size-4" />
          )}
          {busy ? t("导出中…") : `${t("导出")} ${picked.length} ${t("张")}`}
        </Button>

        {done.length > 0 ? (
          <ul className="space-y-1 rounded-lg bg-muted px-3 py-2 text-[11px] text-muted-foreground">
            {done.map((line) => (
              <li key={line} className="font-mono">
                ✓ {line}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
