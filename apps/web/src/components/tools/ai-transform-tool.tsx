"use client";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import { editImageDirect } from "@/lib/server-api";
import { Download, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * AI 变换：换场景 / 扩图 / 三视图 / 平面转 3D / 上身效果。
 *
 * 五个动作共用一个组件，差别只在「要不要遮罩」和「prompt 是什么」：
 * - 换场景、三视图、转 3D、上身：整图重画，不传 mask
 * - 扩图：先把画布按目标比例撑大，撑出来的部分是透明的 → 那就是 mask
 *
 * 这里必须调模型。「把这张图变成三视图」「换成大理石台面」都不是像素运算能回答的事。
 */

export type AiMode = "scene" | "expand" | "views" | "flat-3d" | "wear";

type Preset = { key: string; label: string; prompt: string };

const SCENES: Preset[] = [
  {
    key: "studio",
    label: "纯色棚拍",
    prompt:
      "Place this product on a seamless light grey studio backdrop with soft diffused lighting and a subtle contact shadow. Keep the product exactly as it is — same shape, same colours, same details. Photorealistic e-commerce photo.",
  },
  {
    key: "marble",
    label: "大理石台面",
    prompt:
      "Place this product on a white marble surface with a bright window light from the left, soft shadow, minimal props. Keep the product identical. Photorealistic.",
  },
  {
    key: "wood",
    label: "木纹桌面",
    prompt:
      "Place this product on a warm walnut wood table, morning daylight, shallow depth of field, cozy minimal styling. Keep the product identical. Photorealistic.",
  },
  {
    key: "outdoor",
    label: "户外自然光",
    prompt:
      "Place this product on a natural stone ledge outdoors with soft overcast daylight, blurred greenery behind, gentle shadow. Keep the product identical. Photorealistic.",
  },
  {
    key: "gradient",
    label: "渐变色底",
    prompt:
      "Place this product on a smooth studio gradient background (soft peach to cream), clean soft shadow, modern minimal look. Keep the product identical. Photorealistic.",
  },
];

const ASPECTS = [
  { key: "1:1", label: "1:1", ratio: 1 },
  { key: "4:5", label: "4:5", ratio: 0.8 },
  { key: "16:9", label: "16:9", ratio: 16 / 9 },
  { key: "9:16", label: "9:16", ratio: 9 / 16 },
] as const;

const FIXED: Record<
  Exclude<AiMode, "scene" | "expand">,
  { label: string; prompt: string }
> = {
  views: {
    label: "三视图",
    prompt:
      "Draw a three-view sheet of this exact object: front view, side view and back view, arranged in a row on a pure white background, orthographic, consistent scale, consistent colour and details. Product design presentation style, no text, no labels.",
  },
  "flat-3d": {
    label: "平面转 3D",
    prompt:
      "Turn this flat 2D artwork into a 3D rendered object with soft studio lighting, slightly rounded bevels, matte plastic and soft metal materials, gentle reflections, subtle contact shadow, on a plain neutral background. Keep the composition and colours recognisable.",
  },
  wear: {
    label: "上身效果",
    prompt:
      "Show a fashion model wearing this garment, full body, standing against a clean light studio backdrop, natural daylight, editorial e-commerce look. The garment must keep its exact colour, cut, print and details.",
  },
};

function round16(n: number) {
  return Math.max(16, Math.round(n / 16) * 16);
}

export function AiTransformTool({
  img,
  mode,
}: { img: HTMLImageElement; mode: AiMode }) {
  const { t } = useLocale();
  const { session } = useAuth();
  const token = session?.access_token;

  const [scene, setScene] = useState<string>("studio");
  const [aspect, setAspect] = useState<string>("16:9");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outSize, setOutSize] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);

  // 扩图要先算目标画布，尺寸给用户看，别让他猜
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (mode !== "expand") {
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
      setOutSize(`${w} × ${h}`);
      return;
    }
    const target = ASPECTS.find((a) => a.key === aspect)?.ratio ?? 16 / 9;
    const current = w / h;
    // 只扩不缩：要更宽就保留高度、把宽度撑出去；要更高反之。
    // 保留的那一条边必须往上取整（ceil），用 round 会把 900 压成 896，等于偷裁 4px。
    const w16 = Math.ceil(w / 16) * 16;
    const h16 = Math.ceil(h / 16) * 16;
    const canvasW =
      target > current ? Math.max(w16, round16(h16 * target)) : w16;
    const canvasH =
      target > current ? h16 : Math.max(h16, round16(w16 / target));
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.drawImage(
      img,
      Math.round((canvasW - w) / 2),
      Math.round((canvasH - h) / 2),
    );
    setOutSize(`${canvasW} × ${canvasH}`);
  }, [img, mode, aspect]);

  function buildRequest(): { image: string; mask?: string } | null {
    if (mode !== "expand") {
      // 整图重画：不传 mask，服务端会当整图编辑
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      return { image: canvas.toDataURL("image/png") };
    }

    const canvas = previewRef.current;
    if (!canvas) return null;
    const w = canvas.width;
    const h = canvas.height;
    const mask = document.createElement("canvas");
    mask.width = w;
    mask.height = h;
    const mctx = mask.getContext("2d");
    if (!mctx) return null;
    mctx.fillStyle = "#000000";
    mctx.fillRect(0, 0, w, h);
    // 原图所在的那块保留（遮罩不透明），扩出来的透明区域交给模型画
    const ox = Math.round((w - img.naturalWidth) / 2);
    const oy = Math.round((h - img.naturalHeight) / 2);
    mctx.clearRect(ox, oy, img.naturalWidth, img.naturalHeight);

    return {
      image: canvas.toDataURL("image/png"),
      mask: mask.toDataURL("image/png"),
    };
  }

  function buildPrompt() {
    if (mode === "scene") {
      const chosen = SCENES.find((s) => s.key === scene) ?? SCENES[0];
      return chosen?.prompt ?? "";
    }
    if (mode === "expand") {
      return "Extend this image naturally to fill the expanded canvas. Continue the existing textures, colours, perspective and lighting seamlessly into the new area. Do not move, resize or redraw the original subject.";
    }
    return FIXED[mode].prompt;
  }

  async function run() {
    if (!token) {
      setError(t("需要先登录才能用 AI 生成"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const req = buildRequest();
      if (!req) {
        setError(t("这张图处理不了，换一张试试"));
        return;
      }
      const base = buildPrompt();
      const finalPrompt = prompt.trim()
        ? `${base}\n\nExtra instruction: ${prompt.trim()}`
        : base;
      const res = await editImageDirect(token, {
        prompt: finalPrompt,
        image: req.image,
        ...(req.mask ? { mask: req.mask } : {}),
      });
      setResult(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("生成失败，再试一次"));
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
    a.download = `look-${mode}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          <canvas
            ref={previewRef}
            className="block w-full"
            aria-label={t("输入预览")}
          />
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          {t("输出")} {outSize}
          {mode === "expand" ? ` · ${t("灰白区域将由 AI 补全")}` : ""}
        </p>
        {result ? (
          <div className="overflow-hidden rounded-xl border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result} alt={t("生成结果")} className="block w-full" />
          </div>
        ) : null}
      </div>

      <div className="space-y-5">
        {mode === "scene" ? (
          <div className="space-y-2">
            <span className="text-xs font-medium text-foreground/75">
              {t("场景")}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {SCENES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setScene(s.key)}
                  className={`h-8 rounded-md border text-[11px] transition-colors ${
                    scene === s.key
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-foreground/70 hover:text-foreground"
                  }`}
                >
                  {t(s.label)}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {mode === "expand" ? (
          <div className="space-y-2">
            <span className="text-xs font-medium text-foreground/75">
              {t("扩到比例")}
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {ASPECTS.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setAspect(a.key)}
                  className={`h-8 rounded-md border text-[11px] transition-colors ${
                    aspect === a.key
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-foreground/70"
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground/75">
            {t("补充要求")}
          </span>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={t("可选。例：背景要暖一点，加一点咖啡豆当道具")}
            className="w-full resize-none rounded-md border border-border bg-background px-2.5 py-2 text-[13px] leading-relaxed"
          />
        </label>

        {error ? (
          <p className="rounded-lg bg-destructive/10 px-3 py-2 text-[11.5px] leading-relaxed text-destructive">
            {error}
          </p>
        ) : null}

        {token ? (
          <Button className="w-full" onClick={() => void run()} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : result ? (
              <RefreshCw className="mr-2 size-4" />
            ) : null}
            {busy ? t("生成中…") : result ? t("再来一张") : t("开始生成")}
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
          <Button
            variant="outline"
            className="w-full"
            onClick={() => void download()}
          >
            <Download className="mr-2 size-4" />
            {t("下载结果")}
          </Button>
        ) : null}

        <p className="rounded-lg bg-muted px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          {t(
            "每张消耗积分。生成结果不保证产品细节 100% 不变，交付前自己核一遍。",
          )}
        </p>
      </div>
    </div>
  );
}
