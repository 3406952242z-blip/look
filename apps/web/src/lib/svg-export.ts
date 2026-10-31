import { readSelectedIds } from "./excalidraw-selection";

/**
 * 导出 SVG。
 *
 * 分两种情形，说清楚以免用户被结果误导：
 *   · 画布上的矢量元素（矩形/线/文字/手绘）→ 真矢量，缩放无损；
 *   · 图片元素 → 以 base64 内嵌进 SVG 的 <image>，文件是 SVG，但图本身是位图。
 * 这是 Excalidraw 的导出语义，也是竞品「SVG 导出」的实际行为；要位图变矢量得另做描摹
 * （vtracer 那类），字和细线会变形，属于另一条产品路线，不在这一版里假装能做。
 */

export type SvgExportResult = { bytes: number; fileName: string; vectorCount: number; imageCount: number };

const VECTOR_TYPES = new Set(["rectangle", "ellipse", "diamond", "line", "arrow", "text", "freedraw"]);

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
  options: { fileNamePrefix?: string } = {},
): Promise<SvgExportResult> {
  const scene = (api.getSceneElements?.() ?? []) as { id: string; type?: string; isDeleted?: boolean }[];
  const fromAppState = Object.entries(api.getAppState?.()?.selectedElementIds ?? {})
    .filter(([, selected]) => selected === true)
    .map(([id]) => id);
  const selectionIds = (api.getSelection?.() ?? fromAppState ? (api.getSelection?.() ?? []) as { id?: string }[] : [])
    .map((el) => el.id)
    .filter((id): id is string => typeof id === "string");
  const chosen = pickSvgElements(scene, selectionIds);
  if (chosen.length === 0) return { bytes: 0, fileName: "", vectorCount: 0, imageCount: 0 };

  const { exportToSvg } = await import("@excalidraw/excalidraw");
  const svg = await exportToSvg({
    elements: chosen as never,
    appState: {
      exportBackground: true,
      viewBackgroundColor: api.getAppState?.()?.viewBackgroundColor ?? "#ffffff",
    } as never,
    files: (api.getFiles?.() ?? {}) as never,
    exportPadding: 8,
  });

  const text = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([text], { type: "image/svg+xml;charset=utf-8" });
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${(options.fileNamePrefix ?? "look-canvas").replace(/[\\/:*?"<>|]+/g, "-")}-${stamp}.svg`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  const { vectorCount, imageCount } = countByKind(chosen);
  return { bytes: blob.size, fileName, vectorCount, imageCount };
}
