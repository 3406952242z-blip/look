import { writePsdBuffer } from "ag-psd";

import { type TextRaster, rasterizeTextLayer } from "./text-raster.js";

import { PNG } from "pngjs";

import { decodeJpeg } from "./raster.js";

/**
 * 分层 PSD 导出。
 *
 * 交付物为什么必须是分层的：客户拿到一张 PNG，改一个字就得回来找你；
 * 拿到一个图层列表，他自己就能动。这是 Lovart 最实用的一项能力，
 * 而我们这边画布上本来就是结构化的（文字是文字、图是图），
 * 导出时如果拍平成一张位图，等于把已有信息扔掉。
 *
 * 能做到的：文字 → 可编辑文字层（字号/颜色/字体名带过去）；图片 → 独立图层；
 * 同一次生成（runId）的图 → 一个组；背景 → 独立填充层。
 *
 * 做不到的，不假装：Excalidraw 的矩形/箭头/手绘在 PSD 里没有等价的可编辑语义，
 * 我们也不在服务端栅格化它们（那会把矢量变成位图，比不导出更糟）。
 * 这些元素被跳过并计数，界面照实告诉用户有几个没进去。
 */

export type PsdElement = {
  id: string;
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  opacity?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  strokeColor?: string;
  backgroundColor?: string;
  fileId?: string | null;
  isDeleted?: boolean;
  groupIds?: string[];
  customData?: { source?: string };
};

export type CanvasFileRecord = Record<
  string,
  { dataURL?: string; storageUrl?: string; mimeType?: string; created?: number }
>;

export type ShapeKind = "rectangle" | "ellipse" | "diamond";

export type PlannedLayer =
  | {
      kind: "shape";
      id: string;
      name: string;
      shape: ShapeKind;
      color: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
    }
  | {
      kind: "text";
      id: string;
      name: string;
      text: string;
      fontSize: number;
      color: string;
      font: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
    }
  | {
      kind: "image";
      id: string;
      name: string;
      fileId: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
    }
  | { kind: "group"; id: string; name: string; childIds: string[] };

export type PlanResult = {
  layers: PlannedLayer[];
  skipped: Record<string, number>;
  bounds: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
};

const PADDING = 40;
const MAX_SIDE = 8000;

/** Excalidraw 的 fontFamily 是数字枚举，PSD 里要的是字体名 */
export function psdFontName(
  fontFamily: number | undefined,
  text: string,
): string {
  const hasCjk = /[\u3400-\u9fff\u3040-\u30ff]/.test(text);
  if (hasCjk) return "MicrosoftYaHei";
  switch (fontFamily) {
    case 2:
      return "Helvetica";
    case 3:
      return "CascadiaCode-Regular";
    default:
      return "Virgil";
  }
}

function hexToRgb(
  color: string | undefined,
  fallback = { r: 20, g: 20, b: 20 },
): { r: number; g: number; b: number } {
  if (!color) return fallback;
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return fallback;
  const value = Number.parseInt(match[1]!, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function labelFor(element: PsdElement, index: number): string {
  if (element.type === "text" && element.text) {
    const line = element.text.split("\n")[0]?.trim() ?? "";
    return line.length > 0 ? line.slice(0, 24) : `文字 ${index + 1}`;
  }
  if (element.type === "image") return `图片 ${index + 1}`;
  return `${element.type ?? "元素"} ${index + 1}`;
}

function runGroupId(element: PsdElement): string | null {
  const group = element.groupIds?.find((id) => id.startsWith("run-"));
  return group ?? null;
}

/**
 * 纯几何/结构规划：不读字节、不写文件，方便单测。
 * 顺序即 PSD 的图层顺序（PSD 里 children[0] 是最上层，所以这里从后往前放）。
 */
export function planLayers(elements: PsdElement[]): PlanResult {
  const live = elements.filter((el) => !el.isDeleted);
  const skipped: Record<string, number> = {};
  const drawable = live.filter((el) => {
    const isText =
      el.type === "text" &&
      typeof el.text === "string" &&
      el.text.trim().length > 0;
    const isImage =
      el.type === "image" &&
      typeof el.fileId === "string" &&
      el.fileId.length > 0;
    const isShape =
      el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond";
    if (isText || isImage || isShape) return true;
    const key = el.type ?? "unknown";
    skipped[key] = (skipped[key] ?? 0) + 1;
    return false;
  });

  if (drawable.length === 0) {
    return {
      layers: [],
      skipped,
      bounds: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
    };
  }

  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const el of drawable) {
    const x = el.x ?? 0;
    const y = el.y ?? 0;
    const w = el.width ?? 0;
    const h = el.height ?? 0;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }
  // 留白后夹到上限：PSD 超过 8000 边，Photoshop 打开会非常慢甚至报错
  left -= PADDING;
  top -= PADDING;
  right += PADDING;
  bottom += PADDING;
  const width = Math.min(MAX_SIDE, Math.max(1, Math.ceil(right - left)));
  const height = Math.min(MAX_SIDE, Math.max(1, Math.ceil(bottom - top)));

  const layers: PlannedLayer[] = [];
  // 同一次生成的图归到一组：PS 里可以整组显隐/移动，对应画布上的"一组结果"
  const groups = new Map<string, PlannedLayer[]>();
  drawable.forEach((el, index) => {
    const box = {
      left: Math.round((el.x ?? 0) - left),
      top: Math.round((el.y ?? 0) - top),
      right: Math.round((el.x ?? 0) - left + (el.width ?? 0)),
      bottom: Math.round((el.y ?? 0) - top + (el.height ?? 0)),
    };
    const name = labelFor(el, index);
    let layer: PlannedLayer;
    if (
      el.type === "rectangle" ||
      el.type === "ellipse" ||
      el.type === "diamond"
    ) {
      // 形状走矢量路径层：PS 里是可以用直接选择工具改节点的路径，不是烧好的像素。
      // 填充色优先用元素的背景色（Excalidraw 里"有填充"就是这个），否则用描边色。
      layer = {
        kind: "shape",
        id: el.id,
        name,
        shape: el.type,
        color:
          el.backgroundColor && el.backgroundColor !== "transparent"
            ? el.backgroundColor
            : (el.strokeColor ?? "#333333"),
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
        width: Math.max(1, Math.round(el.width ?? 1)),
        height: Math.max(1, Math.round(el.height ?? 1)),
      };
    } else if (el.type === "text") {
      layer = {
        kind: "text",
        id: el.id,
        name,
        text: el.text ?? "",
        fontSize: el.fontSize ?? 20,
        color: el.strokeColor ?? "#141414",
        font: psdFontName(el.fontFamily, el.text ?? ""),
        ...box,
      };
    } else {
      layer = {
        kind: "image",
        id: el.id,
        name,
        fileId: el.fileId as string,
        ...box,
      };
    }
    const group = runGroupId(el);
    if (group) {
      const list = groups.get(group) ?? [];
      list.push(layer);
      groups.set(group, list);
    } else {
      layers.push(layer);
    }
  });

  for (const [groupId, children] of groups) {
    layers.push({
      kind: "group",
      id: groupId,
      name: `生成组 ${groupId.replace(/^run-/, "").slice(0, 6)}`,
      childIds: children.map((child) => child.id),
    });
    layers.push(...children);
  }

  return {
    layers,
    skipped,
    bounds: { left, top, right, bottom, width, height },
  };
}

/** 从 canvas content 的 files 表里取出图片字节 */
export function decodeCanvasFile(
  file: CanvasFileRecord[string] | undefined,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (!file) return null;
  let bytes: Buffer | null = null;
  if (file.dataURL?.startsWith("data:")) {
    const comma = file.dataURL.indexOf(",");
    if (comma > 0) bytes = Buffer.from(file.dataURL.slice(comma + 1), "base64");
  }
  if (!bytes) return null;
  return decodeRaster(bytes, file.mimeType);
}

export function decodeRaster(
  bytes: Buffer,
  mimeType: string | undefined,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (mimeType === "image/jpeg" || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
    const jpeg = decodeJpeg(bytes);
    const data = new Uint8ClampedArray(jpeg.width * jpeg.height * 4);
    for (let i = 0, j = 0; i < jpeg.data.length; i += 3, j += 4) {
      data[j] = jpeg.data[i]!;
      data[j + 1] = jpeg.data[i + 1]!;
      data[j + 2] = jpeg.data[i + 2]!;
      data[j + 3] = 255;
    }
    return { width: jpeg.width, height: jpeg.height, data };
  }
  try {
    const png = PNG.sync.read(bytes);
    return {
      width: png.width,
      height: png.height,
      data: new Uint8ClampedArray(png.data),
    };
  } catch {
    return null;
  }
}

const KAPPA = 0.5522847498307936;

/** 形状路径：坐标相对图层左上角，knots 每点 6 个数（入控制点、锚点、出控制点） */
export function shapePath(shape: ShapeKind, width: number, height: number) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const knot = (x: number, y: number) => ({
    linked: true,
    points: [x, y, x, y, x, y],
  });

  if (shape === "ellipse") {
    const kx = (w / 2) * KAPPA;
    const ky = (h / 2) * KAPPA;
    return {
      open: false,
      fillRule: "non-zero" as const,
      knots: [
        { linked: false, points: [w / 2 - kx, 0, w / 2, 0, w / 2 + kx, 0] },
        { linked: false, points: [w, h / 2 - ky, w, h / 2, w, h / 2 + ky] },
        { linked: false, points: [w / 2 + kx, h, w / 2, h, w / 2 - kx, h] },
        { linked: false, points: [0, h / 2 + ky, 0, h / 2, 0, h / 2 - ky] },
      ],
    };
  }

  if (shape === "diamond") {
    return {
      open: false,
      fillRule: "non-zero" as const,
      knots: [knot(w / 2, 0), knot(w, h / 2), knot(w / 2, h), knot(0, h / 2)],
    };
  }

  return {
    open: false,
    fillRule: "non-zero" as const,
    knots: [knot(0, 0), knot(w, 0), knot(w, h), knot(0, h)],
  };
}

export type PsdBuildResult = {
  buffer: Buffer;
  width: number;
  height: number;
  textLayers: number;
  imageLayers: number;
  shapeLayers: number;
  groups: number;
  skipped: Record<string, number>;
  missingImages: number;
  /** 成功贴上位图兜底的文字层数（其余只有文字对象，PS 打开会弹更新文字图层） */
  textRasters: number;
};

/**
 * 生成 PSD。图片解不出来的层会被计数跳过（而不是让整次导出失败）：
 * 一张图挂了不该让你拿不到另外九层。
 */
export async function buildPsd(input: {
  elements: PsdElement[];
  files: CanvasFileRecord;
  background?: string;
  /**
   * ZIP 压缩。实测同内容能小一半，但 ag-psd 文档明说"部分软件可能读不了"，
   * 所以不默认开 —— 交付文件打不开是致命的，体积小是次要的。
   */
  compress?: boolean;
  /**
   * 给文字层渲染位图兜底（默认开）。
   * 关掉只在排查问题时用：PS 打开会弹"更新文字图层"，缺字体也会被替换。
   */
  rasterizeText?: boolean;
}): Promise<PsdBuildResult> {
  const plan = planLayers(input.elements);
  if (plan.layers.length === 0) {
    return {
      buffer: Buffer.alloc(0),
      width: 0,
      height: 0,
      textLayers: 0,
      imageLayers: 0,
      shapeLayers: 0,
      groups: 0,
      skipped: plan.skipped,
      missingImages: 0,
      textRasters: 0,
    };
  }

  const { width, height } = plan.bounds;
  const byId = new Map<string, PlannedLayer>();
  for (const layer of plan.layers) byId.set(layer.id, layer);

  let textLayers = 0;
  let imageLayers = 0;
  let shapeLayers = 0;
  let groups = 0;
  let missingImages = 0;

  // 先把所有文字层的位图渲染好（要读字体文件，异步），再同步拼 children
  const textRasters = new Map<string, TextRaster | null>();
  let textRastersDone = 0;
  if (input.rasterizeText !== false) {
    for (const layer of plan.layers) {
      if (layer.kind !== "text") continue;
      const raster = await rasterizeTextLayer({
        text: layer.text,
        fontSize: layer.fontSize,
        color: layer.color,
        font: layer.font,
        left: layer.left,
        top: layer.top,
        right: layer.right,
        bottom: layer.bottom,
      });
      if (raster) {
        textRasters.set(layer.id, raster);
        textRastersDone += 1;
      }
    }
  }

  const children: Record<string, unknown>[] = [];
  // PSD 的 children 顺序 = 从上层到下层；plan 里按画布顺序，反转过来视觉上才一致
  for (const planned of [...plan.layers].reverse()) {
    if (planned.kind === "text") {
      textLayers += 1;
      const raster = textRasters.get(planned.id);
      children.push({
        name: planned.name,
        text: {
          text: planned.text,
          style: {
            fontSize: planned.fontSize,
            fillColor: hexToRgb(planned.color),
            font: { name: planned.font },
          },
        },
        ...(raster ? { imageData: raster } : {}),
        left: planned.left,
        top: planned.top,
        right: Math.max(planned.left + 1, planned.right),
        bottom: Math.max(planned.top + 1, planned.bottom),
      });
      continue;
    }
    if (planned.kind === "shape") {
      shapeLayers += 1;
      const local = {
        left: planned.left,
        top: planned.top,
        right: planned.right,
        bottom: planned.bottom,
      };
      const width = Math.max(1, planned.right - planned.left);
      const height = Math.max(1, planned.bottom - planned.top);
      children.push({
        name: planned.name,
        imageData: solidFill(width, height, planned.color),
        ...local,
        // 整层都"在路径内"：视觉上就是一个实心形状，但它带着可编辑的矢量轮廓
        vectorMask: {
          paths: [shapePath(planned.shape, width, height)],
          fillStartsWithAllPixels: false,
        },
      });
      continue;
    }
    if (planned.kind === "image") {
      const raster = decodeCanvasFile(input.files[planned.fileId]);
      if (!raster) {
        missingImages += 1;
        continue;
      }
      imageLayers += 1;
      children.push({
        name: planned.name,
        imageData: raster,
        left: planned.left,
        top: planned.top,
        right: Math.max(planned.left + 1, planned.right),
        bottom: Math.max(planned.top + 1, planned.bottom),
      });
      continue;
    }
    groups += 1;
    const members: (Record<string, unknown> | null)[] = planned.childIds
      .map((id) => byId.get(id))
      .filter(
        (layer): layer is PlannedLayer =>
          Boolean(layer) && layer!.kind !== "group",
      )
      .reverse()
      .map((layer) => {
        if (layer.kind === "text") {
          const raster = textRasters.get(layer.id);
          return {
            name: layer.name,
            text: {
              text: layer.text,
              style: {
                fontSize: layer.fontSize,
                fillColor: hexToRgb(layer.color),
                font: { name: layer.font },
              },
            },
            ...(raster ? { imageData: raster } : {}),
            left: layer.left,
            top: layer.top,
            right: Math.max(layer.left + 1, layer.right),
            bottom: Math.max(layer.top + 1, layer.bottom),
          };
        }
        if (layer.kind !== "image") return null;
        const raster = decodeCanvasFile(input.files[layer.fileId]);
        if (!raster) {
          missingImages += 1;
          return null;
        }
        imageLayers += 1;
        return {
          name: layer.name,
          imageData: raster,
          left: layer.left,
          top: layer.top,
          right: Math.max(layer.left + 1, layer.right),
          bottom: Math.max(layer.top + 1, layer.bottom),
        };
      })
      .filter((child): boolean => child !== null) as Record<string, unknown>[];

    if (members.length === 0) continue;
    children.push({ name: planned.name, opened: true, children: members });
  }

  const buffer = Buffer.from(
    writePsdBuffer(
      {
        width,
        height,
        children: [
          ...children,
          {
            name: "背景",
            imageData: solidFill(width, height, input.background),
            left: 0,
            top: 0,
            right: width,
            bottom: height,
          },
        ],
      } as never,
      input.compress === true ? { compress: true } : {},
    ),
  );

  return {
    buffer,
    width,
    height,
    textLayers,
    imageLayers,
    shapeLayers,
    groups,
    skipped: plan.skipped,
    missingImages,
    textRasters: textRastersDone,
  };
}

function solidFill(
  width: number,
  height: number,
  background: string | undefined,
) {
  const { r, g, b } = hexToRgb(background ?? "#ffffff", {
    r: 255,
    g: 255,
    b: 255,
  });
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return { width, height, data };
}
