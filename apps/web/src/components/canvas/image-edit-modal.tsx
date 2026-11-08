"use client";

import { Modal } from "@/components/ui/modal";

/**
 * ImageEditModal — P0 圈选局部重绘 / 扩图
 *
 * 局部重绘: user drags a rect over the image; we send the original plus an
 * RGBA mask whose TRANSPARENT pixels mark the region to regenerate.
 * 扩图: the image is padded on a larger transparent canvas and only the new
 * border area is masked transparent, so the model paints outward.
 *
 * The result is uploaded server-side and returned as a signed URL; the
 * client fetches it and inserts a fresh Excalidraw image element below the
 * source element.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { runAssetTool, uploadAsset } from "@/lib/assets-api";
import {
  createExcalidrawImageElement,
  fetchAsDataURL,
} from "@/lib/canvas-elements";
import { getServerBaseUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";
import { editImageDirect } from "@/lib/server-api";

type SourceElement = {
  id: string;
  fileId: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Mode =
  | "inpaint"
  | "outpaint"
  | "background"
  | "text"
  | "layer"
  | "upscale";

const MAX_DISPLAY = 460;

function round16(n: number): number {
  return Math.max(16, Math.round(n / 16) * 16);
}

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

export function ImageEditModal({
  sourceElement,
  excalidrawApi,
  accessToken,
  onClose,
}: {
  sourceElement: SourceElement;
  excalidrawApi: any;
  accessToken: string;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<Mode>("inpaint");
  const [prompt, setPrompt] = useState("");
  // "text" mode: what the selected text should be replaced with
  const [replaceText, setReplaceText] = useState("");
  const [quality, setQuality] = useState<"standard" | "hd">("hd");
  const [outpaintScale, setOutpaintScale] = useState(1.5);
  /** 放大倍数：复用素材库那条已经过单测的 upscale 实现 */
  const [upscaleScale, setUpscaleScale] = useState<2 | 4>(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [selRect, setSelRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const displayRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // Load the source image from the Excalidraw files map
  useEffect(() => {
    const files = excalidrawApi?.getFiles?.() ?? {};
    const entry = files[sourceElement.fileId];
    const dataURL: string | undefined = entry?.dataURL;
    if (!dataURL) {
      setError("找不到原图数据，请重新选择图片。");
      return;
    }
    const image = new Image();
    image.onload = () => setImg(image);
    image.onerror = () => setError("原图加载失败。");
    image.src = dataURL;
  }, [excalidrawApi, sourceElement.fileId]);

  const displayScale = img
    ? Math.min(
        MAX_DISPLAY / img.naturalWidth,
        MAX_DISPLAY / img.naturalHeight,
        1,
      )
    : 1;
  const dispW = img ? Math.round(img.naturalWidth * displayScale) : 0;
  const dispH = img ? Math.round(img.naturalHeight * displayScale) : 0;

  // Outpaint preview geometry (display coords)
  const padDispW =
    mode === "outpaint" ? Math.round((dispW * (outpaintScale - 1)) / 2) : 0;
  const padDispH =
    mode === "outpaint" ? Math.round((dispH * (outpaintScale - 1)) / 2) : 0;
  const canvasDispW = dispW + padDispW * 2;
  const canvasDispH = dispH + padDispH * 2;

  // Redraw the preview canvas
  useEffect(() => {
    const canvas = displayRef.current;
    if (!canvas || !img) return;
    canvas.width = canvasDispW;
    canvas.height = canvasDispH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasDispW, canvasDispH);

    // checkerboard background so transparent (to-edit) areas read clearly
    const cell = 12;
    for (let y = 0; y < canvasDispH; y += cell) {
      for (let x = 0; x < canvasDispW; x += cell) {
        ctx.fillStyle = (x / cell + y / cell) % 2 === 0 ? "#e5e7eb" : "#f3f4f6";
        ctx.fillRect(x, y, cell, cell);
      }
    }

    ctx.drawImage(img, padDispW, padDispH, dispW, dispH);

    if ((mode === "inpaint" || mode === "text") && selRect) {
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(selRect.x, selRect.y, selRect.w, selRect.h);
      ctx.fillStyle = "rgba(239,68,68,0.15)";
      ctx.fillRect(selRect.x, selRect.y, selRect.w, selRect.h);
      ctx.setLineDash([]);
    }
    if (mode === "outpaint") {
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(0.5, 0.5, canvasDispW - 1, canvasDispH - 1);
      ctx.setLineDash([]);
    }
  }, [
    img,
    dispW,
    dispH,
    canvasDispW,
    canvasDispH,
    mode,
    selRect,
    padDispW,
    padDispH,
  ]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if ((mode !== "inpaint" && mode !== "text") || loading) return;
    const p = toCanvasCoords(e);
    dragStartRef.current = p;
    setSelRect({ x: p.x, y: p.y, w: 0, h: 0 });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const p = toCanvasCoords(e);
    setSelRect({
      x: Math.min(start.x, p.x),
      y: Math.min(start.y, p.y),
      w: Math.abs(p.x - start.x),
      h: Math.abs(p.y - start.y),
    });
  };

  const onPointerUp = () => {
    dragStartRef.current = null;
  };

  const buildRequest = useCallback((): {
    image: string;
    mask?: string;
  } | null => {
    if (!img) return null;
    if (mode === "inpaint" || mode === "text") {
      if (!selRect || selRect.w < 8 || selRect.h < 8) return null;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const mask = document.createElement("canvas");
      mask.width = w;
      mask.height = h;
      const ctx = mask.getContext("2d");
      if (!ctx) return null;
      // fully opaque = preserved; clearRect => transparent = editable
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      ctx.clearRect(
        selRect.x / displayScale,
        selRect.y / displayScale,
        selRect.w / displayScale,
        selRect.h / displayScale,
      );
      const files = excalidrawApi.getFiles?.() ?? {};
      const image: string = files[sourceElement.fileId]?.dataURL;
      return { image, mask: mask.toDataURL("image/png") };
    }
    if (mode === "background") {
      // Whole-image edit, no mask: ask the model to swap the background
      const files = excalidrawApi.getFiles?.() ?? {};
      const image: string = files[sourceElement.fileId]?.dataURL;
      return image ? { image } : null;
    }
    // outpaint: pad onto a transparent canvas (multiples of 16)
    const padX = round16((img.naturalWidth * (outpaintScale - 1)) / 2);
    const padY = round16((img.naturalHeight * (outpaintScale - 1)) / 2);
    const w = round16(img.naturalWidth + padX * 2);
    const h = round16(img.naturalHeight + padY * 2);
    const ox = Math.round((w - img.naturalWidth) / 2);
    const oy = Math.round((h - img.naturalHeight) / 2);

    const padded = document.createElement("canvas");
    padded.width = w;
    padded.height = h;
    const pctx = padded.getContext("2d");
    if (!pctx) return null;
    pctx.drawImage(img, ox, oy);

    const mask = document.createElement("canvas");
    mask.width = w;
    mask.height = h;
    const mctx = mask.getContext("2d");
    if (!mctx) return null;
    mctx.fillStyle = "#000000";
    mctx.fillRect(0, 0, w, h);
    mctx.clearRect(ox, oy, img.naturalWidth, img.naturalHeight);

    return {
      image: padded.toDataURL("image/png"),
      mask: mask.toDataURL("image/png"),
    };
  }, [
    img,
    mode,
    selRect,
    outpaintScale,
    excalidrawApi,
    sourceElement.fileId,
    displayScale,
  ]);

  const canSubmit =
    !!img &&
    (mode === "layer" ||
      mode === "upscale" ||
      (mode === "text" ? !!replaceText.trim() : !!prompt.trim())) &&
    !loading &&
    (mode === "outpaint" ||
      mode === "background" ||
      mode === "layer" ||
      mode === "upscale" ||
      (selRect && selRect.w >= 8 && selRect.h >= 8));

  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;

    // Upscale: 复用 /api/assets 的放大工具（2x/4x 已单测），结果作为新元素落在旁边。
    // 代价是素材库里多出「原图 + 结果」两条资产 —— 可复用、可删，比另写一份放大实现划算。
    if (mode === "upscale") {
      setLoading(true);
      setError(null);
      try {
        const files = excalidrawApi?.getFiles?.() ?? {};
        const srcDataURL: string | undefined =
          files[sourceElement.fileId]?.dataURL;
        if (!srcDataURL) throw new Error("找不到原图数据，请重新选择图片。");
        const blob = await (await fetch(srcDataURL)).blob();
        const file = new File([blob], `canvas-${Date.now()}.png`, {
          type: blob.type || "image/png",
        });
        const uploaded = await uploadAsset(accessToken, file, [
          "upscale-source",
        ]);
        const result = await runAssetTool(accessToken, {
          assetId: uploaded.id,
          tool: "upscale",
          scale: upscaleScale,
        });
        const resultUrl = (result as { url?: string }).url;
        if (!resultUrl) throw new Error("放大结果没有可用的图片地址。");
        const dataURL = await fetchAsDataURL(resultUrl);
        const fileId = generateId();
        excalidrawApi.addFiles([
          { id: fileId, dataURL, mimeType: "image/png", created: Date.now() },
        ]);
        const imageElement = createExcalidrawImageElement({
          fileId,
          x: sourceElement.x + sourceElement.width + 48,
          y: sourceElement.y,
          width: sourceElement.width * upscaleScale,
          height: sourceElement.height * upscaleScale,
          title: `${upscaleScale}x 放大`,
          source: "generated",
          storageUrl: resultUrl,
          sourceElementIds: [sourceElement.id],
        });
        excalidrawApi.updateScene({
          elements: [...excalidrawApi.getSceneElements(), imageElement],
          captureUpdate: "IMMEDIATELY",
        });
        onClose();
        return;
      } catch (err) {
        console.error("[upscale] failed:", err);
        setError(err instanceof Error ? err.message : "放大失败，请重试。");
        setLoading(false);
        return;
      }
    }

    // Layer split: i2i background removal via qwen-image-2.0-pro (verified
    // endpoint) — result lands beside the source as a new transparent layer.
    if (mode === "layer") {
      const srcUrl =
        (sourceElement as any).storageUrl || (sourceElement as any).dataUrl;
      if (!srcUrl) {
        setError("缺少源图链接，无法拆分。");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `${getServerBaseUrl()}/api/agent/generate-image`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: ["Bearer", accessToken].join(" "),
            },
            body: JSON.stringify({
              prompt:
                "Remove the background completely. Keep only the main subject exactly as-is with a transparent background. Do not change the subject.",
              model: "qwen-image-2.0-pro",
              aspectRatio: "1:1",
              quality: "standard",
              inputImages: [srcUrl],
            }),
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            (data as any).error?.message ?? "拆分图层失败，请重试。",
          );
        }
        const dataURL = await fetchAsDataURL((data as any).url);
        const fileId = generateId();
        excalidrawApi.addFiles([
          {
            id: fileId,
            dataURL,
            mimeType: (data as any).mimeType ?? "image/png",
            created: Date.now(),
          },
        ]);
        const ratio =
          (data as any).height > 0
            ? (data as any).width / (data as any).height
            : 1;
        const elW = sourceElement.width;
        const elH = Math.round(elW / ratio);
        const imageElement = createExcalidrawImageElement({
          fileId,
          x: sourceElement.x + sourceElement.width + 48,
          y: sourceElement.y,
          width: elW,
          height: elH,
          title: "主体层 · 去背景",
          source: "generated",
          storageUrl: (data as any).url,
          sourceElementIds: [sourceElement.id],
        });
        excalidrawApi.updateScene({
          elements: [...excalidrawApi.getSceneElements(), imageElement],
          captureUpdate: "IMMEDIATELY",
        });
        onClose();
        return;
      } catch (err) {
        console.error("[layer-split] failed:", err);
        setError(err instanceof Error ? err.message : "拆分失败，请重试。");
        setLoading(false);
        return;
      }
    }

    const req = buildRequest();
    if (!req) {
      setError("请先在图上框选要重绘的区域。");
      return;
    }
    setLoading(true);
    setError(null);
    const effectivePrompt =
      mode === "text"
        ? `Replace the text inside the selected region with exactly: "${replaceText.trim()}". Match the original font style, size, weight, color and alignment. Remove any leftover fragments of the old text. Keep everything else in the image unchanged.`
        : prompt.trim();
    try {
      const result = await editImageDirect(accessToken, {
        prompt: effectivePrompt,
        image: req.image,
        ...(req.mask ? { mask: req.mask } : {}),
        quality,
      });
      const dataURL = await fetchAsDataURL(result.url);
      const fileId = generateId();
      excalidrawApi.addFiles([
        { id: fileId, dataURL, mimeType: result.mimeType, created: Date.now() },
      ]);
      // place below the source element, keep result aspect at similar size
      const baseW =
        sourceElement.width * (mode === "outpaint" ? outpaintScale : 1);
      const ratio = result.height > 0 ? result.width / result.height : 1;
      const elW = baseW;
      const elH = Math.round(baseW / ratio);
      const imageElement = createExcalidrawImageElement({
        fileId,
        x: sourceElement.x,
        y: sourceElement.y + sourceElement.height + 48,
        width: elW,
        height: elH,
        title: (mode === "text" ? replaceText.trim() : prompt.trim()).slice(
          0,
          60,
        ),
        source: "generated",
        storageUrl: result.url,
        sourceElementIds: [sourceElement.id],
      });
      const elements = excalidrawApi.getSceneElements();
      excalidrawApi.updateScene({
        elements: [...elements, imageElement],
        captureUpdate: "IMMEDIATELY",
      });
      onClose();
    } catch (err) {
      console.error("[image-edit] failed:", err);
      setError(err instanceof Error ? err.message : "生成失败，请重试。");
      setLoading(false);
    }
  }, [
    canSubmit,
    buildRequest,
    accessToken,
    prompt,
    replaceText,
    quality,
    excalidrawApi,
    sourceElement,
    mode,
    outpaintScale,
    onClose,
  ]);

  return createPortal(
    <Modal open onClose={onClose}>
      <div className="w-[560px] max-w-[95vw] rounded-2xl border-[0.5px] border-border bg-card p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            {t("AI 编辑图片")}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            {t("关闭")}
          </button>
        </div>

        {/* Mode tabs */}
        <div className="mb-3 flex gap-1 rounded-lg bg-muted p-1">
          {(
            [
              ["inpaint", "局部重绘"],
              ["text", "改文字"],
              ["layer", "拆分图层"],
              ["outpaint", "扩图"],
              ["upscale", "放大"],
              ["background", "换背景"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              disabled={loading}
              onClick={() => {
                setMode(m);
                setSelRect(null);
              }}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs transition-colors ${
                mode === m
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Preview canvas */}
        <div className="mb-3 flex justify-center">
          <canvas
            ref={displayRef}
            className={`max-w-full rounded-lg border border-border ${
              mode === "inpaint" || mode === "text"
                ? "cursor-crosshair"
                : "cursor-default"
            }`}
            style={{ touchAction: "none" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
        </div>

        <div className="mb-2 text-[11px] text-muted-foreground">
          {mode === "layer"
            ? "一键把主体从背景中分离，生成透明背景的新图层（可单独移动/下载）"
            : mode === "text"
              ? "框住要修改的文字（红框），在下方输入新文字——AI 会按原字体样式替换"
              : mode === "inpaint"
                ? "在图片上拖拽框选要重绘的区域（红框内会被重新生成）"
                : mode === "upscale"
                  ? "直接放大整张图（不重绘、不改内容），结果作为新元素落在右边"
                  : `在原图四周扩展 ${(outpaintScale - 1) * 100}%（蓝框内的新增区域由 AI 补全）`}
        </div>

        {mode === "upscale" && (
          <div className="mb-2 flex items-center gap-2 text-xs text-foreground">
            <span>{t("放大倍数")}</span>
            {([2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => setUpscaleScale(s)}
                className={`rounded-md border px-2 py-0.5 ${
                  upscaleScale === s
                    ? "border-accent bg-accent/10"
                    : "border-border hover:bg-muted"
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        )}

        {mode === "outpaint" && (
          <div className="mb-2 flex items-center gap-2 text-xs text-foreground">
            <span>{t("扩展比例")}</span>
            {[1.5, 2].map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => setOutpaintScale(s)}
                className={`rounded-md border px-2 py-0.5 ${
                  outpaintScale === s
                    ? "border-accent bg-accent/10"
                    : "border-border hover:bg-muted"
                }`}
              >
                {Math.round((s - 1) * 100)}%
              </button>
            ))}
          </div>
        )}

        {/* Replace-with field for text editing mode */}
        {mode === "text" && (
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            disabled={loading}
            placeholder={t("输入要替换成的文字，如：限时五折")}
            className="mb-2 h-9 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
          />
        )}

        {/* Prompt */}
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={loading}
          hidden={mode === "text" || mode === "layer"}
          placeholder={
            mode === "inpaint"
              ? "描述选中区域要变成什么，如：换成海边的背景"
              : mode === "background"
                ? "描述新背景，如：换成深色影棚背景，保持主体不变"
                : "描述要向四周延展的内容，如：延续复古胶片质感的街景"
          }
          className="mb-2 h-16 w-full resize-none rounded-lg border border-border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
        />

        {error && (
          <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between">
          <select
            value={quality}
            onChange={(e) => setQuality(e.target.value as "standard" | "hd")}
            disabled={loading}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
          >
            <option value="standard">{t("标准质量")}</option>
            <option value="hd">{t("高清")}</option>
          </select>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
            className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground transition-opacity disabled:opacity-40"
          >
            {loading ? "生成中…（约 30-60 秒）" : "生成"}
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
