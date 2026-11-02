"use client";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { editImageDirect } from "@/lib/server-api";
import { Download, Eraser, Loader2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * 魔法擦除 / 去水印。
 *
 * mask 语义按服务端约定：不透明 = 保留，透明 = 重画。所以遮罩画布先铺满黑，
 * 再用 destination-out 把笔迹抠成透明 —— 笔划过的地方才会被重画。
 *
 * 这里必须调模型：要"把这块填成周围的样子"是语义活，本地做不到。
 */

const PRESETS = [
  {
    key: "watermark",
    label: "去水印",
    prompt:
      "Remove the watermark / text overlay inside the masked area. Reconstruct the underlying texture and lighting so it looks untouched. Photorealistic, no text, no logo.",
  },
  {
    key: "object",
    label: "去杂物",
    prompt:
      "Remove the object inside the masked area and fill it seamlessly with the surrounding background, matching texture, colour and lighting. Photorealistic.",
  },
  {
    key: "person",
    label: "去人物",
    prompt:
      "Remove the person inside the masked area and reconstruct the background behind them, matching perspective, texture and lighting. Photorealistic.",
  },
] as const;

type PresetKey = (typeof PRESETS)[number]["key"];

function drawBase(img: HTMLImageElement, maxSide = 1536) {
  const scale = Math.min(
    1,
    maxSide / Math.max(img.naturalWidth, img.naturalHeight),
  );
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, ctx, w, h };
}

export function EraseTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const { session } = useAuth();
  const token = session?.access_token;

  const baseRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);

  const [brush, setBrush] = useState(36);
  const [preset, setPreset] = useState<PresetKey>("watermark");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [strokes, setStrokes] = useState(0);

  useEffect(() => {
    const base = baseRef.current;
    const mask = maskRef.current;
    if (!base || !mask) return;
    const { canvas, w, h } = drawBase(img);
    base.width = w;
    base.height = h;
    const bctx = base.getContext("2d");
    if (!bctx) return;
    bctx.drawImage(canvas, 0, 0);

    mask.width = w;
    mask.height = h;
    const mctx = mask.getContext("2d");
    if (!mctx) return;
    mctx.fillStyle = "#000000";
    mctx.fillRect(0, 0, w, h);

    const ink = inkRef.current;
    if (ink) {
      ink.width = w;
      ink.height = h;
      ink.getContext("2d")?.clearRect(0, 0, w, h);
    }

    setStrokes(0);
    setResult(null);
    setError(null);
  }, [img]);

  function toCanvasPoint(e: React.PointerEvent) {
    const ink = inkRef.current;
    if (!ink) return null;
    const rect = ink.getBoundingClientRect();
    if (rect.width === 0) return null;
    // 用可见画布的 rect 换算，遮罩画布是隐藏的，量不到尺寸
    return {
      x: ((e.clientX - rect.left) / rect.width) * ink.width,
      y: ((e.clientY - rect.top) / rect.height) * ink.height,
      scale: ink.width / rect.width,
    };
  }

  function paint(e: React.PointerEvent) {
    const mask = maskRef.current;
    const ink = inkRef.current;
    const p = toCanvasPoint(e);
    if (!mask || !ink || !p) return;

    // 遮罩：笔迹处抠成透明 = 交给模型重画
    const mctx = mask.getContext("2d");
    if (mctx) {
      mctx.globalCompositeOperation = "destination-out";
      mctx.lineCap = "round";
      mctx.lineJoin = "round";
      mctx.lineWidth = brush * p.scale;
      mctx.beginPath();
      mctx.moveTo(p.x, p.y);
      mctx.lineTo(p.x + 0.01, p.y);
      mctx.stroke();
    }

    // 红笔迹：给用户看"我涂了哪里"
    const ictx = ink.getContext("2d");
    if (ictx) {
      ictx.globalCompositeOperation = "source-over";
      ictx.strokeStyle = "rgba(255, 70, 60, 0.55)";
      ictx.lineCap = "round";
      ictx.lineJoin = "round";
      ictx.lineWidth = brush * p.scale;
      ictx.beginPath();
      ictx.moveTo(p.x, p.y);
      ictx.lineTo(p.x + 0.01, p.y);
      ictx.stroke();
    }
  }

  function onDown(e: React.PointerEvent) {
    drawing.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    paint(e);
    setStrokes((n) => n + 1);
  }

  function onMove(e: React.PointerEvent) {
    if (!drawing.current) return;
    paint(e);
  }

  function onUp() {
    drawing.current = false;
  }

  function clearMask() {
    const mask = maskRef.current;
    if (!mask) return;
    const ctx = mask.getContext("2d");
    if (!ctx) return;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, mask.width, mask.height);
    const ink = inkRef.current;
    ink?.getContext("2d")?.clearRect(0, 0, ink.width, ink.height);
    setStrokes(0);
    setResult(null);
  }

  async function run() {
    const base = baseRef.current;
    const mask = maskRef.current;
    if (!base || !mask) return;
    if (!token) {
      setError(t("需要先登录才能用 AI 擦除"));
      return;
    }
    if (strokes === 0) {
      setError(t("先在图上涂掉要去掉的部分"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const chosen = PRESETS.find((p) => p.key === preset) ?? PRESETS[0];
      const res = await editImageDirect(token, {
        prompt: chosen.prompt,
        image: base.toDataURL("image/png"),
        mask: mask.toDataURL("image/png"),
      });
      setResult(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("擦除失败，再试一次"));
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!result) return;
    const blob = await (await fetch(result)).blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "look-erased.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div
          ref={wrapRef}
          className="relative overflow-hidden rounded-xl border border-border bg-muted"
        >
          <canvas
            ref={baseRef}
            className="block w-full"
            aria-label={t("原图")}
          />
          <canvas ref={maskRef} className="hidden" />
          <canvas
            ref={inkRef}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onUp}
            className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
            aria-label={t("涂抹要去掉的地方")}
          />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t("笔划过的地方才会被重画；涂多了点「重涂」。每张消耗积分。")}
        </p>
      </div>

      <div className="space-y-5">
        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("要做什么")}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={`h-8 rounded-md border text-[11px] transition-colors ${
                  preset === p.key
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-foreground/70 hover:text-foreground"
                }`}
              >
                {t(p.label)}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("笔刷粗细")} · {brush}px
          </span>
          <input
            type="range"
            min={8}
            max={120}
            value={brush}
            onChange={(e) => setBrush(Number(e.target.value))}
            className="w-full"
          />
        </label>

        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1"
            onClick={clearMask}
            disabled={busy}
          >
            <Undo2 className="mr-1.5 size-3.5" />
            {t("重涂")}
          </Button>
        </div>

        {error ? (
          <p className="rounded-lg bg-destructive/10 px-3 py-2 text-[11.5px] leading-relaxed text-destructive">
            {error}
          </p>
        ) : null}

        {token ? (
          <Button className="w-full" onClick={run} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Eraser className="mr-2 size-4" />
            )}
            {busy ? t("重画中…") : t("擦掉并补全")}
          </Button>
        ) : (
          <Link
            href="/login"
            className="flex h-9 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {t("登录后使用")}
          </Link>
        )}

        {result ? (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={result}
              alt={t("擦除结果")}
              className="w-full rounded-lg border border-border"
            />
            <Button className="w-full" onClick={() => void download()}>
              <Download className="mr-2 size-4" />
              {t("下载结果")}
            </Button>
          </div>
        ) : null}

        <Link
          href="/canvas"
          className="block rounded-lg border border-border px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
        >
          {t("要连着改好几处？在画布里可以直接圈选重画 →")}
        </Link>
      </div>
    </div>
  );
}
