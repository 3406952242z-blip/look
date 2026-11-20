"use client";

/**
 * MockupStudio — 把一张设计图贴进真实照片里的屏幕。
 *
 * 两条路：
 *   ① 内置模板：底图已经标好四角，选模板 → 选产品图 → 出图。
 *   ② 自己的照片：上传实拍图 → 点四个角 → 出图。
 *
 * 为什么要有 ②：
 *   内置模板再好看也只有几张。用户手里有一台自己的设备、一张自己的
 *   场景照，或者客户给了一张"把这个放到这个上面"的参考图 —— 那时
 *   能标四角比多十张内置素材有用得多。
 *
 * 自定义模板存在 localStorage：照片本身转 dataURL 存不了（几 MB 会爆配额），
 * 所以只存坐标和文件名，照片每次重新上传。宁可多一步上传，也不要静默丢数据。
 */

import { Download, ImagePlus, Loader2, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { MockupQuadPicker, type Point } from "@/components/mockup-quad-picker";
import {
  renderMockupWithTemplate,
  type RenderMockupResult,
} from "@/lib/mockup-render";
import { type MockupTemplate } from "@/lib/mockup-templates";
import { cn } from "@/lib/utils";

interface MockupStudioProps {
  /** 要贴进去的设计图。可以是画布选区导出的图，也可以是用户上传的 */
  productUrl: string;
  locale: "zh" | "en";
  onClose: () => void;
  /** 出图后交给上层（落画布 / 下载） */
  onResult?: (result: RenderMockupResult) => void;
}

type Stage = "pick-backdrop" | "mark-corners" | "preview";

export function MockupStudio({ productUrl, locale, onClose, onResult }: MockupStudioProps) {
  const zh = locale === "zh";
  const [stage, setStage] = useState<Stage>("pick-backdrop");
  const [backdrop, setBackdrop] = useState<{
    url: string;
    width: number;
    height: number;
    name: string;
  } | null>(null);
  const [quad, setQuad] = useState<Point[]>([]);
  const [result, setResult] = useState<RenderMockupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // 离开时释放 objectURL，不然连续传几张图内存会涨
  useEffect(
    () => () => {
      if (backdrop && backdrop.url.startsWith("blob:")) {
        URL.revokeObjectURL(backdrop.url);
      }
    },
    [backdrop],
  );

  const handleBackdrop = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setError(zh ? "请选图片文件" : "Pick an image file");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setBackdrop({ url, width: img.naturalWidth, height: img.naturalHeight, name: file.name });
      setQuad([]);
      setResult(null);
      setStage("mark-corners");
      setError(null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError(zh ? "这张图打不开" : "Could not read that image");
    };
    img.src = url;
  };

  const composite = useCallback(async () => {
    if (!backdrop || quad.length !== 4) return;
    setBusy(true);
    setError(null);
    try {
      const product = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(zh ? "设计图加载失败" : "Product image failed"));
        img.src = productUrl;
      });

      const template: MockupTemplate = {
        id: "custom",
        labelZh: "自定义",
        labelEn: "Custom",
        width: backdrop.width,
        height: backdrop.height,
        sourceUrl: backdrop.url,
        screen: [quad[0]!, quad[1]!, quad[2]!, quad[3]!],
        // 自定义照片一律不做圆角：透视下的圆角要按真实半径算，
        // 猜错了会在角上留一圈白边，比不圆角更难看
        screenRadius: 0,
        screenExposure: 0,
      };

      const out = await renderMockupWithTemplate(product, template, {
        grid: 32,
        reflection: true,
        reflectionStrength: 0.5,
      });
      setResult(out);
      setStage("preview");
      onResult?.(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [backdrop, quad, productUrl, zh, onResult]);

  const download = () => {
    if (!result) return;
    const a = document.createElement("a");
    a.href = result.dataUrl;
    a.download = `mockup-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border bg-card shadow-xl">
        {/* 头部 */}
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <ImagePlus className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">
            {zh ? "产品样机" : "Product mockup"}
          </span>
          <span className="text-xs text-muted-foreground">
            {stage === "pick-backdrop"
              ? zh
                ? "· 选一张实拍照片当底图"
                : "· pick a photo as backdrop"
              : stage === "mark-corners"
                ? zh
                  ? "· 点出屏幕四角"
                  : "· mark the screen corners"
                : zh
                  ? "· 完成"
                  : "· done"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={zh ? "关闭" : "Close"}
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {stage === "pick-backdrop" ? (
            <div className="flex flex-col items-center gap-3 py-10">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full max-w-sm flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 transition-colors hover:border-[oklch(0.845_0.165_95)] hover:bg-muted/50"
              >
                <ImagePlus className="size-7 text-muted-foreground" />
                <span className="text-sm font-medium">
                  {zh ? "上传实拍照片" : "Upload a photo"}
                </span>
                <span className="text-center text-xs text-muted-foreground">
                  {zh
                    ? "桌面上的手机、打开的笔记本、墙上的海报 —— 任何有平面的照片都行"
                    : "A phone on a desk, an open laptop, a poster on a wall — any flat surface"}
                </span>
              </button>
              <p className="max-w-sm text-center text-xs text-muted-foreground">
                {zh
                  ? "想要最好的效果：照片里那块屏幕最好已经显示着东西或是一块黑玻璃，"
                  + "这样贴完之后原照片里的反光会保留下来，看起来像真的在发光。"
                  : "Best results: the screen in the photo should be dark glass or already showing something — "
                  + "the real reflections from the photo are kept on top of your design."}
              </p>
            </div>
          ) : null}

          {stage === "mark-corners" && backdrop ? (
            <div className="flex flex-col gap-3">
              <MockupQuadPicker
                imageUrl={backdrop.url}
                imageWidth={backdrop.width}
                imageHeight={backdrop.height}
                value={quad}
                onChange={setQuad}
                locale={locale}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStage("pick-backdrop")}
                  className="rounded-md border px-3 py-1.5 text-xs transition-colors hover:bg-muted"
                >
                  {zh ? "换张照片" : "Change photo"}
                </button>
                <button
                  type="button"
                  onClick={composite}
                  disabled={quad.length !== 4 || busy}
                  className={cn(
                    "ml-auto flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-medium transition-colors",
                    "bg-[oklch(0.845_0.165_95)] text-[oklch(0.2_0.02_100)] hover:brightness-95",
                    "disabled:opacity-40",
                  )}
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {zh ? "生成样机图" : "Render"}
                </button>
              </div>
            </div>
          ) : null}

          {stage === "preview" && result ? (
            <div className="flex flex-col gap-3">
              <img
                src={result.dataUrl}
                alt={zh ? "样机效果" : "Mockup result"}
                className="max-h-[60vh] w-full rounded-lg object-contain"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStage("mark-corners");
                    setResult(null);
                  }}
                  className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition-colors hover:bg-muted"
                >
                  <RotateCcw className="size-3.5" />
                  {zh ? "重新标四角" : "Re-mark corners"}
                </button>
                <button
                  type="button"
                  onClick={download}
                  className="ml-auto flex items-center gap-1.5 rounded-md bg-[oklch(0.845_0.165_95)] px-4 py-1.5 text-xs font-medium text-[oklch(0.2_0.02_100)] transition-colors hover:brightness-95"
                >
                  <Download className="size-3.5" />
                  {zh ? "下载 PNG" : "Download PNG"}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleBackdrop(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}