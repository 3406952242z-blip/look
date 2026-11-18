"use client";

import { AiTransformTool } from "@/components/tools/ai-transform-tool";
import { BackgroundSwapTool } from "@/components/tools/bg-swap-tool";
import { EraseTool } from "@/components/tools/erase-tool";
import { MultiSizeTool } from "@/components/tools/multi-size-tool";
import { ProductCardTool } from "@/components/tools/product-card-tool";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import {
  cloneImageData,
  cutoutBoxOnData,
  downloadCanvas,
  imageToCanvas,
  mirrorTileCanvas,
  repeatTileCanvas,
} from "@/lib/tools/canvas-utils";
import { recolorPixels, rgbToHex } from "@/lib/tools/color";
import { mirrorTile, repeatTile } from "@/lib/tools/seamless";
import { useImageSource } from "@/lib/tools/use-image-source";
import { computeFit } from "@/lib/tools/white-bg";
import {
  ArrowUpRight,
  Box,
  Boxes,
  Download,
  Eraser,
  Frame,
  ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  PaintBucket,
  Scan,
  Shirt,
  Sparkles,
  Wand2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * 工具页：把"一次点击就出结果"的能力从画布里搬出来。
 *
 * 这里的三件事全部在浏览器里算完 —— 不上传、不烧积分、不发模型请求。
 * 客户发来一张图，要的是"白底 / 无缝 / 换个颜色"，不该先学一遍画布。
 */

type ToolKey =
  | "white-bg"
  | "seamless"
  | "recolor"
  | "multi-size"
  | "bg-swap"
  | "product-card"
  | "erase"
  | "scene"
  | "expand"
  | "views"
  | "flat-3d"
  | "wear";

const CAPABILITY_CARDS = [
  {
    href: "/canvas",
    name: "去背",
    note: "AI 抠图，透明底 PNG · 在画布工具栏",
  },
  {
    href: "/canvas",
    name: "描摹 / 转曲",
    note: "位图转矢量、文字转路径 · 在画布工具栏",
  },
  {
    href: "/canvas",
    name: "文字提取",
    note: "图上文字变可编辑图层，底图自动擦字",
  },
  {
    href: "/canvas",
    name: "导出 PSD / PDF / SVG",
    note: "分层 PSD、提案 PDF、矢量 SVG",
  },
  {
    href: "/assets",
    name: "2x / 4x 放大",
    note: "服务端重采样，输出精确倍数尺寸",
  },
] as const;

function download(blobUrl: string, filename: string) {
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  a.click();
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function drawToCanvas(img: HTMLImageElement, maxSide = 1600) {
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

// ---------------------------------------------------------------------------
// 白底图
// ---------------------------------------------------------------------------

function WhiteBackgroundTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [threshold, setThreshold] = useState(246);
  const [padding, setPadding] = useState(0.08);
  const [aspect, setAspect] = useState(1);
  const [size, setSize] = useState(1200);
  const [px, setPx] = useState("");
  const [removed, setRemoved] = useState<number | null>(null);

  // 两个尺寸各缓存一份：预览碰 800 的（64 万像素），下载才用输出尺寸的
  const previewSrc = useImageSource(img, 700);
  const outSrc = useImageSource(img, Math.max(size, 1200));
  const scratch = useMemo(() => document.createElement("canvas"), []);

  /** 给定最长边合成一张：预览 900，下载按用户选的尺寸 */
  const compose = useCallback(
    (maxSide: number) => {
      const src = maxSide <= 700 ? previewSrc : outSrc;
      if (!src.raw) return null;
      const data = cloneImageData(src.raw);
      const box = cutoutBoxOnData(data, threshold);
      scratch.width = src.width;
      scratch.height = src.height;
      const sctx = scratch.getContext("2d");
      if (!sctx) return null;
      sctx.putImageData(data, 0, 0);
      const cut = scratch;
      const fit = computeFit({
        srcWidth: box.width,
        srcHeight: box.height,
        aspect,
        padding,
        size: maxSide,
      });
      const out = document.createElement("canvas");
      out.width = fit.width;
      out.height = fit.height;
      const ctx = out.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, fit.width, fit.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        cut,
        box.x,
        box.y,
        box.width,
        box.height,
        fit.x,
        fit.y,
        fit.drawW,
        fit.drawH,
      );
      return {
        canvas: out,
        px: `${fit.width} × ${fit.height}`,
        removed: box.removedRatio,
      };
    },
    [previewSrc, outSrc, scratch, threshold, padding, aspect],
  );

  useEffect(() => {
    const target = previewRef.current;
    if (!target) return;
    const made = compose(700);
    if (!made) return;
    target.width = made.canvas.width;
    target.height = made.canvas.height;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(made.canvas, 0, 0);
    setPx(made.px);
    setRemoved(made.removed);
  }, [compose]);

  function download() {
    const made = compose(size);
    if (made) downloadCanvas(made.canvas, `look-white-bg-${size}.png`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="rounded-xl border border-border bg-[conic-gradient(from_180deg,#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)] bg-[length:16px_16px] p-3">
        <canvas
          ref={previewRef}
          className="mx-auto block max-h-[460px] w-auto"
          aria-label={t("白底图预览")}
        />
      </div>

      <div className="space-y-5">
        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("白底阈值")} · {threshold}
          </span>
          <input
            type="range"
            min={225}
            max={254}
            value={threshold}
            aria-label={t("白底阈值")}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="w-full"
          />
          <span className="block text-[11.5px] leading-relaxed text-muted-foreground">
            {t("越大越只去掉纯白。灰底、纱质、投影要用画布里的 AI 去背。")}
          </span>
        </label>

        {removed !== null && removed < 0.05 ? (
          <p className="rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900">
            {t("这张图背景不是白色，阈值只去掉了")}{" "}
            {Math.round(removed * 100)}%
            {t("，现在只做了裁边和留白。要去背请到画布选中这张图，用工具栏的「去背」。")}
          </p>
        ) : null}

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("四周留白")} · {Math.round(padding * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={25}
            value={Math.round(padding * 100)}
            aria-label={t("四周留白")}
            onChange={(e) => setPadding(Number(e.target.value) / 100)}
            className="w-full"
          />
        </label>

        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("画面比例")}
          </span>
          <div className="flex gap-1.5">
            {[
              { label: "1:1", value: 1 },
              { label: "4:5", value: 0.8 },
              { label: "3:4", value: 0.75 },
              { label: "16:9", value: 16 / 9 },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => setAspect(o.value)}
                className={`h-8 flex-1 rounded-md border text-[11px] transition-colors ${
                  aspect === o.value
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-foreground/70 hover:text-foreground"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("输出长边")}
          </span>
          <select
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value={800}>800 px</option>
            <option value={1200}>1200 px</option>
            <option value={1600}>1600 px</option>
            <option value={2000}>2000 px</option>
          </select>
        </label>

        <p className="font-mono text-[11px] text-muted-foreground">
          {t("预览")} {px} · {t("下载")} {size}px
        </p>

        <Button className="w-full" onClick={download}>
          <Download className="mr-2 size-4" />
          {t("下载 PNG")}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 四方连续
// ---------------------------------------------------------------------------

function SeamlessTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [times, setTimes] = useState(3);
  const [tilePx, setTilePx] = useState("");

  // 单块只跟图片有关；平铺次数只影响预览，别为了拖滑杆重算单块
  const tiled = useMemo(() => mirrorTileCanvas(imageToCanvas(img, 900)), [img]);

  useEffect(() => {
    const target = previewRef.current;
    if (!target) return;
    const big = repeatTileCanvas(tiled, times);
    target.width = big.width;
    target.height = big.height;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(big, 0, 0);
    setTilePx(`${tiled.width} × ${tiled.height}`);
  }, [tiled, times]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          <canvas
            ref={previewRef}
            className="block w-full"
            aria-label={t("平铺效果预览")}
          />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t("上图是平铺后的效果；接缝处应当看不到线。下载的是单块。")}
        </p>
      </div>

      <div className="space-y-5">
        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("预览平铺")} · {times} × {times}
          </span>
          <input
            type="range"
            min={2}
            max={6}
            value={times}
            aria-label={t("预览平铺")}
            onChange={(e) => setTimes(Number(e.target.value))}
            className="w-full"
          />
        </label>

        <p className="font-mono text-[11px] text-muted-foreground">
          {t("单块")} {tilePx}
        </p>

        <Button
          className="w-full"
          onClick={() => downloadCanvas(tiled, "look-seamless.png")}
        >
          <Download className="mr-2 size-4" />
          {t("下载单块 PNG")}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 智能换色
// ---------------------------------------------------------------------------

function RecolorTool({ img }: { img: HTMLImageElement }) {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [from, setFrom] = useState("#c0392b");
  const [to, setTo] = useState("#1f6feb");
  const [hueTol, setHueTol] = useState(28);
  const [lightTol, setLightTol] = useState(0.32);
  const [changed, setChanged] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const src = useImageSource(img, 1200);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !src.raw) return;
    const w = src.width;
    const h = src.height;
    canvas.width = w;
    canvas.height = h;
    const view = canvas.getContext("2d");
    if (!view) return;

    // 复制一份数据再改，原图那份保留给下一次滑杆用
    const data = cloneImageData(src.raw);
    const fromRgb = hexToRgbSafe(from);
    const toRgb = hexToRgbSafe(to);
    if (fromRgb && toRgb) {
      const n = recolorPixels(data.data, {
        from: fromRgb,
        to: toRgb,
        hueTolerance: hueTol,
        lightTolerance: lightTol,
        keepLightness: true,
        keepSaturation: true,
      });
      setChanged(Math.round((n / (w * h)) * 100));
    }
    view.putImageData(data, 0, 0);
  }, [src, from, to, hueTol, lightTol]);

  // 滑杆连拖会把 render 排成一串；用 rAF 合并，一帧只算一次
  useEffect(() => {
    let raf = requestAnimationFrame(() => render());
    return () => cancelAnimationFrame(raf);
  }, [render]);

  function onPick(e: React.MouseEvent<HTMLElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.round(
      ((e.clientY - rect.top) / rect.height) * canvas.height,
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const px = ctx.getImageData(x, y, 1, 1).data;
    if (!px || px[3] === 0) return;
    const hex = rgbToHex({ r: px[0] ?? 0, g: px[1] ?? 0, b: px[2] ?? 0 });
    setFrom(hex);
    setPicked(hex);
  }

  function onDownload() {
    const canvas = canvasRef.current;
    if (canvas) downloadCanvas(canvas, "look-recolor.png");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          {/* 包一层 button：焦点与键盘触发交给原生元素，画布本身只负责渲染取色 */}
          <button
            type="button"
            onClick={onPick}
            className="block w-full cursor-crosshair"
          >
            <canvas
              ref={canvasRef}
              className="w-full"
              aria-label={t("点图上任意一处取色")}
            />
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t(
            "在图上点一下取色 —— 新手最稳的做法；取到的色会出现在右侧色块里。",
          )}
        </p>
      </div>

      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <label className="flex-1 space-y-1.5">
            <span className="text-xs font-medium text-foreground/75">
              {t("源色")}
            </span>
            <input
              type="color"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 w-full cursor-pointer rounded-md border border-border bg-background"
            />
          </label>
          <label className="flex-1 space-y-1.5">
            <span className="text-xs font-medium text-foreground/75">
              {t("换成")}
            </span>
            <input
              type="color"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 w-full cursor-pointer rounded-md border border-border bg-background"
            />
          </label>
        </div>

        {picked ? (
          <p className="font-mono text-[11px] text-muted-foreground">
            {t("取色")} {picked}
          </p>
        ) : null}

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("色相容差")} · {hueTol}°
          </span>
          <input
            type="range"
            min={0}
            max={90}
            value={hueTol}
            onChange={(e) => setHueTol(Number(e.target.value))}
            aria-label={t("色相容差")}
            className="w-full"
          />
          <span className="block text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "颜色差多少还算同一个色。越大抓得越宽，也越容易染到不该染的地方。",
            )}
          </span>
        </label>

        <label className="block space-y-2">
          <span className="text-xs font-medium text-foreground/75">
            {t("明度容差")} · {Math.round(lightTol * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={80}
            value={Math.round(lightTol * 100)}
            onChange={(e) => setLightTol(Number(e.target.value) / 100)}
            aria-label={t("明度容差")}
            className="w-full"
          />
          <span className="block text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "亮暗差多少还算同一处。光影层次多就调高，想只换最亮的部分就调低。",
            )}
          </span>
        </label>

        <p className="rounded-lg bg-muted px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
          {t("覆盖了画面")} {changed}%{" "}
          {t("的像素。太少就调高容差，边缘溢色就调低。")}
        </p>

        <Button className="w-full" onClick={onDownload}>
          <Download className="mr-2 size-4" />
          {t("下载 PNG")}
        </Button>

        <Link
          href="/canvas"
          className="block rounded-lg border border-border px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
        >
          {t("边缘不规则（头发、纱、投影）走画布里的 AI 去背 →")}
        </Link>
      </div>
    </div>
  );
}

function hexToRgbSafe(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const v = m[1] ?? "";
  return {
    r: parseInt(v.slice(0, 2), 16),
    g: parseInt(v.slice(2, 4), 16),
    b: parseInt(v.slice(4, 6), 16),
  };
}

// ---------------------------------------------------------------------------
// 页面
// ---------------------------------------------------------------------------

const TOOL_META: Record<
  ToolKey,
  {
    name: string;
    note: string;
    icon: typeof Wand2;
    group: "commerce" | "image" | "ai";
  }
> = {
  "product-card": {
    name: "主图套版",
    note: "产品图 + 标题 + 价格，直接出电商主图。字是画上去的，不会出错",
    icon: Frame,
    group: "commerce",
  },
  "multi-size": {
    name: "多尺寸导出",
    note: "一张图出淘宝、抖音、小红书、A4 印刷等六种尺寸",
    icon: Layers,
    group: "commerce",
  },
  "bg-swap": {
    name: "换背景",
    note: "纯色 / 渐变 / 原图虚化，主体不动",
    icon: PaintBucket,
    group: "commerce",
  },
  "white-bg": {
    name: "白底图",
    note: "白棚照片 → 干净电商主图，留白和比例可调",
    icon: Scan,
    group: "image",
  },
  seamless: {
    name: "四方连续",
    note: "一张图 → 可无限平铺的无缝图案（镜像拼贴）",
    icon: Sparkles,
    group: "image",
  },
  recolor: {
    name: "智能换色",
    note: "点取一个颜色，整片换掉，保留明暗层次",
    icon: Wand2,
    group: "image",
  },
  scene: {
    name: "换场景",
    note: "产品图放进棚拍、大理石、木纹、户外五种场景，产品本身不动",
    icon: ImageIcon,
    group: "ai",
  },
  expand: {
    name: "AI 扩图",
    note: "按目标比例撑大画布，缺的那块由 AI 顺着纹理补出来",
    icon: Maximize2,
    group: "ai",
  },
  views: {
    name: "三视图",
    note: "一张图出正面 / 侧面 / 背面三视图，白底正交",
    icon: Boxes,
    group: "ai",
  },
  "flat-3d": {
    name: "平面转 3D",
    note: "平面稿变成有材质、有倒角、有投影的 3D 实物感渲染",
    icon: Box,
    group: "ai",
  },
  wear: {
    name: "上身效果",
    note: "服装上身示意图，用于拍摄前的方向确认",
    icon: Shirt,
    group: "ai",
  },
  erase: {
    name: "魔法擦除 / 去水印",
    note: "涂掉不要的东西，AI 补全成周围的样子。按张计积分",
    icon: Eraser,
    group: "ai",
  },
};

const GROUP_ORDER: Array<{
  key: "commerce" | "image" | "ai";
  title: string;
  hint: string;
}> = [
  { key: "commerce", title: "电商主图", hint: "本地运行 · 不耗积分" },
  { key: "image", title: "图像处理", hint: "本地运行 · 不耗积分" },
  { key: "ai", title: "AI 工具", hint: "需要模型 · 按张计积分" },
];

export default function ToolsPage() {
  const { t } = useLocale();
  const [active, setActive] = useState<ToolKey | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [filename, setFilename] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const next = await loadImage(file);
      setImg(next);
      setFilename(file.name);
    } catch {
      setError(t("这张图读不出来，换一张试试"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[.18em] text-muted-foreground">
          <Wand2 className="size-3.5" />
          {t("工具箱")}
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("一次点击，出结果")}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t(
            "这三件事都在你的浏览器里算完：不上传、不排队、不耗积分。需要模型的事（AI 去背、描摹、文字提取、分层 PSD）仍然在画布里。",
          )}
        </p>
      </header>

      {active ? (
        <section className="mb-8 rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">
                {t(TOOL_META[active].name)}
              </h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                {t("本地运行")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
              >
                <ImagePlus className="mr-1.5 size-3.5" />
                {img ? t("换一张") : t("选图片")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setActive(null)}>
                {t("收起")}
              </Button>
            </div>
          </div>

          {error ? (
            <p className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}

          {!img ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex h-56 w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              {loading ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <ImagePlus className="size-5" />
              )}
              <span className="text-sm">
                {t("点这里选一张图，或直接拖进来")}
              </span>
              <span className="text-[11px]">
                {t("PNG / JPG / WebP，单边 ≤ 4000px 最快")}
              </span>
            </button>
          ) : (
            <div className="space-y-4">
              {/* 导出前必须能看见自己选的是哪张图。只给文件名＝让用户盲操作。 */}
              <div className="flex items-center gap-3">
                <img
                  src={img.src}
                  alt={filename}
                  className="size-14 shrink-0 rounded-lg border border-border bg-muted object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate font-mono text-[11px] text-foreground/80">
                    {filename}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {img.naturalWidth} × {img.naturalHeight}
                  </p>
                </div>
              </div>
              {active === "white-bg" ? <WhiteBackgroundTool img={img} /> : null}
              {active === "seamless" ? <SeamlessTool img={img} /> : null}
              {active === "recolor" ? <RecolorTool img={img} /> : null}
              {active === "multi-size" ? <MultiSizeTool img={img} /> : null}
              {active === "bg-swap" ? <BackgroundSwapTool img={img} /> : null}
              {active === "product-card" ? <ProductCardTool img={img} /> : null}
              {active === "erase" ? <EraseTool img={img} /> : null}
              {active === "scene" ? (
                <AiTransformTool img={img} mode="scene" />
              ) : null}
              {active === "expand" ? (
                <AiTransformTool img={img} mode="expand" />
              ) : null}
              {active === "views" ? (
                <AiTransformTool img={img} mode="views" />
              ) : null}
              {active === "flat-3d" ? (
                <AiTransformTool img={img} mode="flat-3d" />
              ) : null}
              {active === "wear" ? (
                <AiTransformTool img={img} mode="wear" />
              ) : null}
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </section>
      ) : null}

      {GROUP_ORDER.map((group) => {
        const items = (Object.keys(TOOL_META) as ToolKey[]).filter(
          (key) => TOOL_META[key].group === group.key,
        );
        return (
          <section key={group.key} className="mb-8">
            <div className="mb-3 flex items-baseline gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">
                {t(group.title)}
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-[.12em] text-muted-foreground/70">
                {t(group.hint)}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((key) => {
                const meta = TOOL_META[key];
                const Icon = meta.icon;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setActive(key);
                      setImg(null);
                      setFilename("");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="group rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/25"
                  >
                    <Icon className="size-4 text-muted-foreground group-hover:text-foreground" />
                    <p className="mt-3 text-[15px] font-medium">
                      {t(meta.name)}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {t(meta.note)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">
          {t("需要模型的能力 · 在画布里")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITY_CARDS.map((card) => (
            <Link
              key={card.name}
              href={card.href}
              className="group flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/25"
            >
              <span>
                <span className="block text-[15px] font-medium">
                  {t(card.name)}
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {t(card.note)}
                </span>
              </span>
              <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
