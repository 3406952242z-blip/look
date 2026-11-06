import * as PptxGenJSNs from "pptxgenjs";

import {
  type CanvasFileRecord,
  type PsdElement,
  planLayers,
  type ShapeKind,
} from "./psd-export.js";

/**
 * PPTX 导出：给客户一份「能自己改字」的幻灯片，而不是一张图。
 *
 * 为什么值得单独做：PDF / PNG 交出去以后，客户要改一个字就得回来找设计师；
 * PPTX 里文字是真文本层，他自己就能改。Lovart 把这件事标成
 * 「PPTX with editable text」，我们就照这个语义做 —— 不塞图片版式冒充。
 *
 * 复用 PSD 导出的 planLayers：元素语义（形状/文字/图片/组）已经在那边定好了，
 * 这里只负责把同一份计划换成 PPTX 的形状与文本框，不重复一套几何逻辑。
 * Excalidraw 的组、箭头、手绘在 PPTX 里没有等价的可编辑语义，跳过并计数。
 */

const PX_PER_INCH = 96;
const MIN_SLIDE_INCHES = 1;
const MAX_SLIDE_INCHES = 56; // PowerPoint 单页上限 56 英寸

function inches(px: number): number {
  return px / PX_PER_INCH;
}

/** 像素字号 → 磅值（96dpi 下 1px = 0.75pt） */
export function pxToPt(px: number): number {
  return Math.max(1, Math.round(px * 0.75));
}

function hexColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const raw = value.startsWith("#") ? value.slice(1) : value;
  return /^[0-9a-fA-F]{6}$/.test(raw) ? raw.toUpperCase() : fallback;
}

const SHAPE_MAP: Record<ShapeKind, "rect" | "ellipse" | "diamond"> = {
  rectangle: "rect",
  ellipse: "ellipse",
  diamond: "diamond",
};

/**
 * 幻灯片尺寸：按画布内容外框换算成英寸，并夹到 PowerPoint 允许的范围。
 * 单独抽出来是为了能在不生成文件的情况下测边界（见 pptx-export.test.ts）。
 */
export function slideSize(bounds: { width: number; height: number }): {
  width: number;
  height: number;
} {
  const clamp = (value: number) =>
    Math.min(MAX_SLIDE_INCHES, Math.max(MIN_SLIDE_INCHES, inches(value)));
  return {
    width: Number(clamp(bounds.width).toFixed(2)),
    height: Number(clamp(bounds.height).toFixed(2)),
  };
}

type PptxSlide = {
  background: unknown;
  addText: (text: string, options: Record<string, unknown>) => void;
  addShape: (shape: unknown, options: Record<string, unknown>) => void;
  addImage: (options: Record<string, unknown>) => void;
};

type PptxInstance = {
  layout: string;
  title: string;
  defineLayout: (options: Record<string, unknown>) => void;
  addSlide: () => PptxSlide;
  write: (options: { outputType: "nodebuffer" }) => Promise<unknown>;
};

/**
 * pptxgenjs 是 UMD 包：CJS 下 `module.exports = PptxGenJS`，ESM 静态导入拿到的是
 * `{ default: module.exports }`，而 tsx/node 的 CJS 互操作又可能再套一层 default。
 * 所以运行时按候选链取构造函数 —— 只在真正用到时才解析，取不到就明确报错，
 * 不要让用户看到「not a constructor」这种内部细节。
 */
function resolvePptxGenJS(): new () => PptxInstance {
  const ns = PptxGenJSNs as unknown as {
    default?: unknown;
    PptxGenJS?: unknown;
  };
  const candidates: unknown[] = [
    ns.default,
    (ns.default as { default?: unknown } | undefined)?.default,
    ns.PptxGenJS,
    PptxGenJSNs,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "function")
      return candidate as unknown as new () => PptxInstance;
  }
  throw new Error("PPTX 生成库加载失败（pptxgenjs 构造函数未找到）");
}

export type PptxBuildResult = {
  buffer: Buffer;
  slides: number;
  texts: number;
  images: number;
  shapes: number;
  /** 跳过的元素类型与数量（组/箭头/手绘等 PPTX 没有可编辑等价物的东西） */
  skipped: Record<string, number>;
};

export async function buildPptx(input: {
  elements: PsdElement[];
  files: CanvasFileRecord;
  background?: string | null;
  title?: string;
}): Promise<PptxBuildResult> {
  const plan = planLayers(input.elements);
  // planLayers 的坐标是绝对坐标，外框可能不从 0 开始 —— 放置时要减掉。
  const offsetX = plan.bounds.left;
  const offsetY = plan.bounds.top;
  const size = slideSize({
    width: plan.bounds.width,
    height: plan.bounds.height,
  });

  const pptx = new (resolvePptxGenJS())();
  pptx.defineLayout({ name: "LOOK_CANVAS", ...size });
  pptx.layout = "LOOK_CANVAS";
  if (input.title) pptx.title = input.title;

  const slide = pptx.addSlide();
  slide.background = {
    color: hexColor(input.background ?? undefined, "FFFFFF"),
  };

  let texts = 0;
  let images = 0;
  let shapes = 0;

  for (const layer of plan.layers) {
    if (layer.kind === "group") continue; // 计入 plan.skipped，PPTX 无分组语义

    const x = inches(layer.left - offsetX);
    const y = inches(layer.top - offsetY);
    const w = inches(Math.max(1, layer.right - layer.left));
    const h = inches(Math.max(1, layer.bottom - layer.top));

    if (layer.kind === "shape") {
      slide.addShape(SHAPE_MAP[layer.shape] as never, {
        x,
        y,
        w,
        h,
        fill: { color: hexColor(layer.color, "FFFFFF") },
        line: { color: hexColor(layer.color, "FFFFFF"), width: 0 },
      });
      shapes += 1;
      continue;
    }

    if (layer.kind === "text") {
      // 真文本层：客户在 PowerPoint / WPS 里双击就能改字，这是他付费买的东西
      slide.addText(layer.text, {
        x,
        y,
        w,
        h,
        fontSize: pxToPt(layer.fontSize),
        color: hexColor(layer.color, "000000"),
        fontFace: layer.font,
        valign: "top",
        align: "left",
        inset: 0,
      });
      texts += 1;
      continue;
    }

    const dataURL = input.files[layer.fileId]?.dataURL;
    if (dataURL?.startsWith("data:")) {
      slide.addImage({ data: dataURL, x, y, w, h });
      images += 1;
    }
  }

  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  return {
    buffer,
    slides: 1,
    texts,
    images,
    shapes,
    skipped: plan.skipped,
  };
}
