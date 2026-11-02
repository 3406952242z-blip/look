"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { contentBox } from "@/lib/tools/white-bg";
import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * 电商主图套版：白底/纯色底 + 产品 + 标题 + 副标题 + 价格角标。
 *
 * 文字用 canvas 直接画，不用生成模型 —— 电商主图上的字一个都不能错，
 * 模型生成的字必然出问题（这是踩过无数次的坑）。
 */

const LAYOUTS = [
  { key: "bottom", label: "文字在下方" },
  { key: "left", label: "文字在左侧" },
] as const;

type LayoutKey = (typeof LAYOUTS)[number]["key"];

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
) {
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = "";
  let consumed = 0;
  for (const ch of chars) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      consumed += 1;
      if (lines.length === maxLines) break;
    } else {
      current = next;
      consumed += 1;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);

  // 还有没排进去的字就补省略号 —— 宁可少一个字，不能悄悄吞掉半句
  if (consumed < chars.length && lines.length > 0) {
    const last = lines[lines.length - 1] ?? "";
    let trimmed = last;
    while (
      trimmed.length > 0 &&
      ctx.measureText(`${trimmed}…`).width > maxWidth
    ) {
      trimmed = trimmed.slice(0, -1);
    }
    lines[lines.length - 1] = `${trimmed}…`;
  }
  return lines;
}

export function ProductCardTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [price, setPrice] = useState("");
  const [bg, setBg] = useState("#ffffff");
  const [ink, setInk] = useState("#16181c");
  const [accent, setAccent] = useState("#b23a26");
  const [layout, setLayout] = useState<LayoutKey>("bottom");
  const [size, setSize] = useState(1200);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;

    // 1) 主体：去白底 + 取外接框
    const scale = Math.min(
      1,
      1200 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const sw = Math.round(img.naturalWidth * scale);
    const sh = Math.round(img.naturalHeight * scale);
    const src = document.createElement("canvas");
    src.width = sw;
    src.height = sh;
    const sctx = src.getContext("2d");
    if (!sctx) return;
    sctx.drawImage(img, 0, 0, sw, sh);
    const data = sctx.getImageData(0, 0, sw, sh);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] ?? 0;
      const g = px[i + 1] ?? 0;
      const b = px[i + 2] ?? 0;
      if (
        Math.min(r, g, b) >= 246 &&
        Math.max(r, g, b) - Math.min(r, g, b) < 12
      ) {
        px[i + 3] = 0;
      }
    }
    sctx.putImageData(data, 0, 0);
    const box = contentBox(px, sw, sh);

    // 2) 版式
    target.width = size;
    target.height = size;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    const hasText = Boolean(title || subtitle || price);
    const pad = size * 0.08;
    const textW = layout === "left" && hasText ? size * 0.38 : size - pad * 2;
    const areaX = layout === "left" && hasText ? size * 0.56 : pad;
    const areaY = pad;
    const areaH = hasText && layout === "bottom" ? size * 0.5 : size - pad * 2;

    const fit = Math.min(textW / box.width, areaH / box.height);
    const dw = Math.round(box.width * fit);
    const dh = Math.round(box.height * fit);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      src,
      box.x,
      box.y,
      box.width,
      box.height,
      Math.round(areaX + (textW - dw) / 2),
      Math.round(areaY + (areaH - dh) / 2),
      dw,
      dh,
    );

    if (hasText) {
      // 文字块按"实际行数"往下排，而不是写死几个 y —— 标题一行和两行时版面不该打架
      const tx = pad;
      const maxW = layout === "left" ? size * 0.4 : size - pad * 2;
      let cursorY = layout === "bottom" ? size * 0.61 : size * 0.18;

      ctx.textAlign = "left";
      ctx.textBaseline = "top";

      if (title) {
        const titleSize = Math.round(size * 0.072);
        ctx.font = `700 ${titleSize}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
        ctx.fillStyle = ink;
        const lines = wrapText(ctx, title, maxW, 2);
        const lineH = titleSize * 1.22;
        lines.forEach((line, i) => {
          ctx.fillText(line, tx, cursorY + i * lineH);
        });
        cursorY += lines.length * lineH + size * 0.024;
      }

      if (subtitle) {
        const subSize = Math.round(size * 0.036);
        ctx.font = `400 ${subSize}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.72;
        ctx.fillText(
          wrapText(ctx, subtitle, maxW, 1)[0] ?? subtitle,
          tx,
          cursorY,
        );
        ctx.globalAlpha = 1;
        cursorY += subSize * 1.5 + size * 0.022;
      }

      if (price) {
        const priceSize = Math.round(size * 0.048);
        ctx.font = `600 ${priceSize}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
        const bw = ctx.measureText(price).width + size * 0.055;
        const bh = priceSize * 1.7;
        ctx.fillStyle = accent;
        ctx.fillRect(tx, cursorY, bw, bh);
        ctx.fillStyle = "#ffffff";
        ctx.textBaseline = "middle";
        ctx.fillText(price, tx + size * 0.0275, cursorY + bh / 2 + 1);
        ctx.textBaseline = "top";
      }
    }
  }, [img, title, subtitle, price, bg, ink, accent, layout, size]);

  function download() {
    canvasRef.current?.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = `look-card-${size}.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          <canvas
            ref={canvasRef}
            className="block w-full"
            aria-label={t("主图预览")}
          />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t("字是画上去的，不是生成的 —— 电商主图上的字一个都不能错。")}
        </p>
      </div>

      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground/75">
            {t("标题")}
          </span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("例：手作陶瓷马克杯")}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-[13px]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground/75">
            {t("副标题")}
          </span>
          <input
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder={t("例：400ml · 可入洗碗机")}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-[13px]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground/75">
            {t("价格")}
          </span>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder={t("例：¥ 89")}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-[13px]"
          />
        </label>

        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("版式")}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {LAYOUTS.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => setLayout(l.key)}
                className={`h-8 rounded-md border text-[11px] transition-colors ${
                  layout === l.key
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-foreground/70"
                }`}
              >
                {t(l.label)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[
            { label: t("底色"), value: bg, set: setBg },
            { label: t("字色"), value: ink, set: setInk },
            { label: t("角标"), value: accent, set: setAccent },
          ].map((c) => (
            <label key={c.label} className="space-y-1.5">
              <span className="block text-[11px] text-muted-foreground">
                {c.label}
              </span>
              <input
                type="color"
                value={c.value}
                onChange={(e) => c.set(e.target.value)}
                className="h-8 w-full cursor-pointer rounded-md border border-border bg-background"
              />
            </label>
          ))}
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground/75">
            {t("输出尺寸")}
          </span>
          <select
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value={800}>800 × 800</option>
            <option value={1200}>1200 × 1200</option>
            <option value={1600}>1600 × 1600</option>
          </select>
        </label>

        <Button className="w-full" onClick={download}>
          <Download className="mr-2 size-4" />
          {t("下载主图")}
        </Button>
      </div>
    </div>
  );
}
