"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import {
  cloneImageData,
  cutoutBoxOnData,
  downloadCanvas,
} from "@/lib/tools/canvas-utils";
import { useImageSource } from "@/lib/tools/use-image-source";
import { Download } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * 换背景（本地）。
 *
 * 三种背景：纯色 / 双色渐变 / 原图虚化。都是像素合成，不调模型 —— 客户要的是
 * "同一张产品图换块底"，不是重新生成一张产品图。
 *
 * 去底仍走阈值法；边缘不规则（头发、纱）在这里做不到，界面直接指向画布的 AI 去背。
 */

type Mode = "solid" | "gradient" | "blur";

/** 预览用 900px（实测 1400px 时每次改动卡 5.4 秒），下载才按原始尺寸重算 */
const PREVIEW_SIDE = 900;
const OUTPUT_SIDE = 2400;

export function BackgroundSwapTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("solid");
  const [c1, setC1] = useState("#f2f2f0");
  const [c2, setC2] = useState("#cfd8e3");
  const [threshold, setThreshold] = useState(246);
  const [padding, setPadding] = useState(0.08);
  const [blur, setBlur] = useState(28);
  const [outPx, setOutPx] = useState("");

  // 原图缓存一次；阈值只改数据副本。之前每次改动都重新缩图 + 读像素，一次 269ms
  // 两个尺寸各缓存一份：预览拿 900 的（改一次只碰 54 万像素），下载才用 2400 的
  const previewSrc = useImageSource(img, PREVIEW_SIDE);
  const outSrc = useImageSource(img, OUTPUT_SIDE);
  const scratch = useMemo(() => document.createElement("canvas"), []);

  /** 给定最长边画一张完成图：预览 900，下载 2400（上限） */
  const compose = useCallback(
    (maxSide: number) => {
      const cached = maxSide <= PREVIEW_SIDE ? previewSrc : outSrc;
      if (!cached.raw) return null;
      const data = cloneImageData(cached.raw);
      const box = cutoutBoxOnData(data, threshold);
      scratch.width = cached.width;
      scratch.height = cached.height;
      const sctx = scratch.getContext("2d");
      if (!sctx) return null;
      sctx.putImageData(data, 0, 0);
      const w = scratch.width;
      const h = scratch.height;

      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      const ctx = out.getContext("2d");
      if (!ctx) return null;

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
        // 虚化要把源画大一圈，否则模糊后四边露底色
        const grow = Math.min(maxSide * 0.12, 120);
        ctx.save();
        ctx.filter = `blur(${blur}px) saturate(1.05)`;
        ctx.drawImage(scratch, -grow, -grow, w + grow * 2, h + grow * 2);
        ctx.restore();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(0, 0, w, h);
      }

      const innerW = w * (1 - padding * 2);
      const innerH = h * (1 - padding * 2);
      const scale = Math.min(innerW / box.width, innerH / box.height);
      const dw = Math.round(box.width * scale);
      const dh = Math.round(box.height * scale);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        scratch,
        box.x,
        box.y,
        box.width,
        box.height,
        Math.round((w - dw) / 2),
        Math.round((h - dh) / 2),
        dw,
        dh,
      );
      return { canvas: out, px: `${w} × ${h}` };
    },
    [previewSrc, outSrc, scratch, mode, c1, c2, threshold, padding, blur],
  );

  // 预览只画到可见画布，不生成 blob（省掉一次编解码）
  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;
    const made = compose(PREVIEW_SIDE);
    if (!made) return;
    target.width = made.canvas.width;
    target.height = made.canvas.height;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(made.canvas, 0, 0);
    setOutPx(made.px);
  }, [compose]);

  function download() {
    const made = compose(OUTPUT_SIDE);
    if (made) downloadCanvas(made.canvas, "look-bg-swap.png");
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
        <p className="font-mono text-[11px] text-muted-foreground">
          {t("预览")} {outPx} · {t("下载按原始尺寸，上限")} {OUTPUT_SIDE}px
        </p>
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
