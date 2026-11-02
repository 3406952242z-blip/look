"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { contentBox } from "@/lib/tools/white-bg";
import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * 换背景（本地）。
 *
 * 三种背景：纯色 / 双色渐变 / 原图虚化。都是像素合成，不调模型 —— 客户要的是
 * "同一张产品图换块底"，不是重新生成一张产品图。
 *
 * 去底仍走阈值法；边缘不规则（头发、纱）在这里做不到，界面直接指向画布的 AI 去背。
 */

type Mode = "solid" | "gradient" | "blur";

export function BackgroundSwapTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("solid");
  const [c1, setC1] = useState("#f2f2f0");
  const [c2, setC2] = useState("#cfd8e3");
  const [threshold, setThreshold] = useState(246);
  const [padding, setPadding] = useState(0.08);
  const [blur, setBlur] = useState(28);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;

    const scale = Math.min(
      1,
      1400 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);

    const src = document.createElement("canvas");
    src.width = w;
    src.height = h;
    const sctx = src.getContext("2d");
    if (!sctx) return;
    sctx.drawImage(img, 0, 0, w, h);

    // 去底：近白且低彩度的像素变透明
    const data = sctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] ?? 0;
      const g = px[i + 1] ?? 0;
      const b = px[i + 2] ?? 0;
      if (
        Math.min(r, g, b) >= threshold &&
        Math.max(r, g, b) - Math.min(r, g, b) < 12
      ) {
        px[i + 3] = 0;
      }
    }
    sctx.putImageData(data, 0, 0);

    const box = contentBox(px, w, h);

    target.width = w;
    target.height = h;
    const ctx = target.getContext("2d");
    if (!ctx) return;

    // 1) 背景
    if (mode === "solid") {
      ctx.fillStyle = c1;
      ctx.fillRect(0, 0, w, h);
    } else if (mode === "gradient") {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, c1);
      grad.addColorStop(1, c2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.save();
      ctx.filter = `blur(${blur}px) saturate(1.05)`;
      // 虚化版本要略微放大，否则模糊后边缘会露出底色
      ctx.drawImage(src, -w * 0.06, -h * 0.06, w * 1.12, h * 1.12);
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(0, 0, w, h);
    }

    // 2) 主体：按留白等比摆放
    const innerW = w * (1 - padding * 2);
    const innerH = h * (1 - padding * 2);
    const scale2 = Math.min(innerW / box.width, innerH / box.height);
    const dw = Math.round(box.width * scale2);
    const dh = Math.round(box.height * scale2);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      src,
      box.x,
      box.y,
      box.width,
      box.height,
      Math.round((w - dw) / 2),
      Math.round((h - dh) / 2),
      dw,
      dh,
    );
  }, [img, mode, c1, c2, threshold, padding, blur]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = "look-bg-swap.png";
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          <canvas
            ref={canvasRef}
            className="block w-full"
            aria-label={t("换背景预览")}
          />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t("白棚照片最准；灰底或带投影的图，先用画布里的 AI 去背再进来。")}
        </p>
      </div>

      <div className="space-y-5">
        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("背景")}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { key: "solid", label: "纯色" },
                { key: "gradient", label: "渐变" },
                { key: "blur", label: "原图虚化" },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMode(m.key)}
                className={`h-8 rounded-md border text-[11px] transition-colors ${
                  mode === m.key
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-foreground/70 hover:text-foreground"
                }`}
              >
                {t(m.label)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex-1 space-y-1.5">
            <span className="text-xs font-medium text-foreground/75">
              {t("色一")}
            </span>
            <input
              type="color"
              value={c1}
              onChange={(e) => setC1(e.target.value)}
              className="h-9 w-full cursor-pointer rounded-md border border-border bg-background"
            />
          </label>
          {mode === "gradient" ? (
            <label className="flex-1 space-y-1.5">
              <span className="text-xs font-medium text-foreground/75">
                {t("色二")}
              </span>
              <input
                type="color"
                value={c2}
                onChange={(e) => setC2(e.target.value)}
                className="h-9 w-full cursor-pointer rounded-md border border-border bg-background"
              />
            </label>
          ) : null}
        </div>

        {mode === "blur" ? (
          <label className="block space-y-2">
            <span className="text-xs font-medium text-foreground/75">
              {t("虚化强度")} · {blur}px
            </span>
            <input
              type="range"
              min={4}
              max={60}
              value={blur}
              onChange={(e) => setBlur(Number(e.target.value))}
              className="w-full"
            />
          </label>
        ) : null}

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("去底阈值")} · {threshold}
          </span>
          <input
            type="range"
            min={225}
            max={254}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="w-full"
          />
        </label>

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("主体留白")} · {Math.round(padding * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={25}
            value={Math.round(padding * 100)}
            onChange={(e) => setPadding(Number(e.target.value) / 100)}
            className="w-full"
          />
        </label>

        <Button className="w-full" onClick={download}>
          <Download className="mr-2 size-4" />
          {t("下载 PNG")}
        </Button>
      </div>
    </div>
  );
}
