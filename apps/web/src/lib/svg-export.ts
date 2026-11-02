import { getServerBaseUrl } from "./env";
import { readSelectedIds } from "./excalidraw-selection";
import { type OutlineFontSource, outlineSvgText } from "./svg-outline";

/**
 * 导出 SVG。
 *
 * 分两种情形，说清楚以免用户被结果误导：
 *   · 画布上的矢量元素（矩形/线/文字/手绘）→ 真矢量，缩放无损；
 *   · 图片元素 → 以 base64 内嵌进 SVG 的 <image>，文件是 SVG，但图本身是位图。
 * 这是 Excalidraw 的导出语义，也是竞品「SVG 导出」的实际行为；要位图变矢量得另做描摹
 * （vtracer 那类），字和细线会变形，属于另一条产品路线，不在这一版里假装能做。
 */

export type SvgExportResult = {
  bytes: number;
  fileName: string;
  vectorCount: number;
  imageCount: number;
  /**
   * 文字元素的数量。
   *
   * SVG 里的 <text> 只存字符 + 字体名，字体本身在打开的人机器上解析。
   * Figma 导出 SVG 默认把文字转曲（svgOutlineText = true）、Illustrator 至少给选项，
   * 我们这里没有转曲能力，所以必须把这件事说出来 —— 客户拿去做印刷/刀模时字会掉，
   * 而"字掉了"这种事故是交付方背锅，不是软件背锅。
   */
  textCount: number;
  /** 已成功转曲的文字段数 */
  outlinedText: number;
  /** 字体取不到、只能保留为 <text> 的段数 */
  keptText: number;
  keptFonts: string[];
};

const VECTOR_TYPES = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "line",
  "arrow",
  "text",
  "freedraw",
]);

export function countByKind(
  elements: { type?: string; isDeleted?: boolean }[],
): { vectorCount: number; imageCount: number } {
  let vectorCount = 0;
  let imageCount = 0;
  for (const element of elements) {
    if (element.isDeleted) continue;
    if (element.type === "image") imageCount += 1;
    else if (VECTOR_TYPES.has(element.type ?? "")) vectorCount += 1;
  }
  return { vectorCount, imageCount };
}

export function countTextElements(
  elements: { type?: string; isDeleted?: boolean; text?: string }[],
): number {
  return elements.filter(
    (element) =>
      !element.isDeleted &&
      element.type === "text" &&
      (element.text ?? "").trim().length > 0,
  ).length;
}

/** 选出要导出的元素：有选中用选中，否则整张画布（与批量导出 zip 保持同一套直觉） */
export function pickSvgElements<T extends { id: string; isDeleted?: boolean }>(
  scene: T[],
  selectionIds: string[] = [],
): T[] {
  const live = scene.filter((el) => !el.isDeleted);
  if (selectionIds.length === 0) return live;
  const selected = new Set(selectionIds);
  const chosen = live.filter((el) => selected.has(el.id));
  return chosen.length > 0 ? chosen : live;
}

/**
 * 瘦身一张 SVG 文本。
 *
 * 优先交给 Worker（多 pass 在一张 1.8MB 的图上要几百毫秒，主线程扛不住）；
 * Worker 起不来或者优化报错就原稿过 —— 宁可文件大，不能导不出来。
 */
async function optimizeSvgMarkup(markup: string): Promise<string> {
  let worker: Worker | null = null;
  if (typeof Worker !== "undefined") {
    try {
      worker = new Worker(new URL("./svg-optimize.worker.ts", import.meta.url));
    } catch (error) {
      console.warn("[svg-export] Worker 起不来，退回主线程", error);
    }
  }

  if (worker) {
    const w = worker;
    const result = await new Promise<string | null>((resolve) => {
      const id = Date.now();
      const timer = setTimeout(() => {
        w.terminate();
        resolve(null);
      }, 15_000);
      w.onmessage = (
        event: MessageEvent<{ id: number; ok: boolean; markup?: string }>,
      ) => {
        if (event.data.id !== id) return;
        clearTimeout(timer);
        w.terminate();
        resolve(event.data.ok && event.data.markup ? event.data.markup : null);
      };
      w.onerror = () => {
        clearTimeout(timer);
        w.terminate();
        resolve(null);
      };
      w.postMessage({ id, markup });
    });
    if (result) return result;
  }

  try {
    const { optimize } = await import("svgo/browser");
    const optimized = optimize(markup, { multipass: true, floatPrecision: 2 });
    if (optimized.data.length > 0 && optimized.data.length < markup.length) {
      return optimized.data;
    }
  } catch (error) {
    console.warn("[svg-export] svgo 优化跳过", error);
  }
  return markup;
}

export async function exportCanvasAsSvg(
  api: {
    getSceneElements?: () => unknown[];
    getSelection?: () => unknown[];
    getFiles?: () => Record<string, unknown>;
    getAppState?: () => {
      viewBackgroundColor?: string;
      selectedElementIds?: Record<string, boolean>;
    };
  },
  options: {
    fileNamePrefix?: string;
    /** 文字转曲：默认开。关掉会保留 <text>，可改字但依赖对方装同名字体。 */
    outlineText?: boolean;
    /** 取字体的地址，默认走本服务的 /api/fonts/file */
    fontUrl?: OutlineFontSource;
    /** svgo 瘦身，默认开；传 false 得到 Excalidraw 原稿 */
    optimize?: boolean;
  } = {},
): Promise<SvgExportResult> {
  const scene = (api.getSceneElements?.() ?? []) as {
    id: string;
    type?: string;
    isDeleted?: boolean;
  }[];
  const selectionIds = readSelectedIds(api);
  const chosen = pickSvgElements(scene, selectionIds);
  if (chosen.length === 0) {
    return {
      bytes: 0,
      fileName: "",
      vectorCount: 0,
      imageCount: 0,
      textCount: 0,
      outlinedText: 0,
      keptText: 0,
      keptFonts: [],
    };
  }

  const { exportToSvg } = await import("@excalidraw/excalidraw");
  const svg = await exportToSvg({
    elements: chosen as never,
    appState: {
      exportBackground: true,
      viewBackgroundColor:
        api.getAppState?.()?.viewBackgroundColor ?? "#ffffff",
    } as never,
    files: (api.getFiles?.() ?? {}) as never,
    exportPadding: 8,
  });

  const { vectorCount, imageCount } = countByKind(chosen);
  const textCount = countTextElements(chosen);
  let markup = new XMLSerializer().serializeToString(svg);
  let outlinedText = 0;
  let keptText = 0;
  let keptFonts: string[] = [];

  if (options.outlineText !== false && textCount > 0) {
    const result = await outlineSvgText(
      markup,
      options.fontUrl ?? defaultFontUrl,
    );
    markup = result.markup;
    outlinedText = result.outlined;
    keptText = result.kept;
    keptFonts = result.keptFamilies;
  }

  // svgo 砍掉 Excalidraw 导出里的冗余属性（典型省 30%–60%）。
  // 走 browser 版，出错就让原稿直接过——宁可文件大，不能导不出来。
  if (options.optimize !== false) {
    markup = await optimizeSvgMarkup(markup);
  }

  const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${(options.fileNamePrefix ?? "look-canvas").replace(/[\\/:*?"<>|]+/g, "-")}-${stamp}.svg`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return {
    bytes: blob.size,
    fileName,
    vectorCount,
    imageCount,
    textCount,
    outlinedText,
    keptText,
    keptFonts,
  };
}

/** 默认字体来源：本服务代取 Google Fonts 的 TTF（浏览器拿到的是 woff2，解析不了） */
export const defaultFontUrl: OutlineFontSource = (family, weight) =>
  `${getServerBaseUrl()}/api/fonts/file?family=${encodeURIComponent(family)}&weight=${weight}`;
