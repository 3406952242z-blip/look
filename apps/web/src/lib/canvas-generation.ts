"use client";

/**
 * 双击空白画布生成图片时的两件事：
 *
 * 1. 先在落点插一个占位框，让"正在生成"发生在画布上，而不是只出现在右下角。
 * 2. 从选中的图片元素里取出真实像素（dataURL），当作参考图发给生成接口。
 *
 * 第一版只做了页脚提示，结果用户看到的是"先什么都没有，然后凭空出现一张图"，
 * 而且因为没发参考图，生成的图跟选中的图毫无关系。
 */

type ExcalidrawLike = {
  getSceneElements: () => readonly any[];
  getAppState: () => any;
  getFiles?: () => Record<string, { dataURL?: string }>;
  updateScene: (scene: { elements: any[]; captureUpdate?: string }) => void;
};

export interface Placeholder {
  elementIds: string[];
  rectId: string;
  /** 服务端作业 id：占位框落地后刷新页面，靠它认领回同一次生成。 */
  jobId?: string;
  /** 幂等键：作业编号没拿到时，靠它把可能已经建好的作业找回来。 */
  clientOperationId?: string;
}

/** 占位框上要带着走的「重放所需信息」，让提交没回执的生成也能救回来。 */
export type PlaceholderReplayInfo = {
  /** 幂等键 */
  clientOperationId?: string;
  /** 原始提示词：重放时按原意重发 */
  prompt?: string;
  aspectRatio?: string;
  model?: string;
  /**
   * 能不能安全重放。带参考图的请求重放会丢参考图，出来的就不是同一张，
   * 所以那种情况不允许重放。
   */
  canReplay?: boolean;
};

/** 占位框上打的标记，用来在重新打开画布时找出「上次没跑完的生成」。 */
export const GENERATING_MARKER = "lookGenerating";

export interface PendingGeneration extends PlaceholderReplayInfo {
  rectId: string;
  elementIds: string[];
  x: number;
  y: number;
  startedAt: number;
  jobId?: string;
}

const SIZE = 600;
const MAX_REFS = 3;

/** 生成过程中贴在画布上的占位框（虚线 + 一行说明）。 */
export function insertGeneratingPlaceholder(
  api: ExcalidrawLike,
  point: { x: number; y: number },
  label: string,
  options?: PlaceholderReplayInfo & { jobId?: string },
): Placeholder | null {
  try {
    const now = Date.now();
    const rectId = `gen-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const textId = `${rectId}-t`;
    const rect = {
      id: rectId,
      type: "rectangle",
      x: point.x,
      y: point.y,
      width: SIZE,
      height: SIZE,
      angle: 0,
      strokeColor: "#9ca3af",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "dashed",
      roughness: 0,
      opacity: 100,
      groupIds: [rectId],
      frameId: null,
      roundness: { type: 3 },
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: [{ type: "text", id: textId }],
      updated: now,
      link: null,
      locked: true,
      // 状态标记：重新打开画布时靠它认出「上次的生成没跑完」
      customData: {
        [GENERATING_MARKER]: true,
        startedAt: now,
        ...(options?.jobId ? { jobId: options.jobId } : {}),
        ...(options?.clientOperationId
          ? { clientOperationId: options.clientOperationId }
          : {}),
        ...(options?.prompt ? { prompt: options.prompt } : {}),
        ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
        ...(options?.model ? { model: options.model } : {}),
        ...(options?.canReplay === false ? { canReplay: false } : {}),
      },
    };
    const text = {
      id: textId,
      type: "text",
      x: point.x + 16,
      y: point.y + SIZE / 2 - 12,
      width: SIZE - 32,
      height: 25,
      angle: 0,
      strokeColor: "#6b7280",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: 0,
      opacity: 100,
      groupIds: [rectId],
      frameId: null,
      roundness: null,
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: now,
      link: null,
      locked: true,
      text: label,
      fontSize: 20,
      fontFamily: 2,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: rectId,
      originalText: label,
      lineHeight: 1.25,
      autoResize: true,
    };
    api.updateScene({
      elements: [...api.getSceneElements(), rect, text],
      captureUpdate: "IMMEDIATELY",
    });
    return {
      elementIds: [rectId, textId],
      rectId,
      ...(options?.jobId ? { jobId: options.jobId } : {}),
      ...(options?.clientOperationId
        ? { clientOperationId: options.clientOperationId }
        : {}),
    };
  } catch {
    return null;
  }
}

/** 生成结束（成功或失败）都要把占位框拿掉，不能让它在画布上过夜。 */
export function removeGeneratingPlaceholder(
  api: ExcalidrawLike,
  placeholder: Placeholder | null,
  replacementElements: any[] = [],
): void {
  if (!placeholder) return;
  try {
    const keep = api
      .getSceneElements()
      .filter((el) => !placeholder.elementIds.includes(el.id));
    api.updateScene({
      elements: [...keep, ...replacementElements],
      captureUpdate: "IMMEDIATELY",
    });
  } catch {
    /* 画布已卸载 */
  }
}

/**
 * 选中元素里能当参考图的像素。
 * Excalidraw 的图片元素只存 fileId，真像素在 files map 里。
 */
export function collectReferenceImages(
  api: ExcalidrawLike,
  elementIds: string[],
): string[] {
  try {
    const elements = api.getSceneElements();
    const files = api.getFiles?.() ?? {};
    const out: string[] = [];
    for (const id of elementIds) {
      const el = elements.find((e) => e.id === id);
      if (!el || el.type !== "image" || !el.fileId) continue;
      const dataURL = files[el.fileId]?.dataURL;
      if (typeof dataURL === "string" && dataURL.startsWith("data:")) {
        out.push(dataURL);
      }
      if (out.length >= MAX_REFS) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** 双击空白时选择已经被清空，这里把"点之前选中的"和"当前选中的"合起来用。 */
export function resolveSourceIds(
  api: ExcalidrawLike,
  snapshot: string[],
): string[] {
  const live = Object.keys(api.getAppState()?.selectedElementIds ?? {});
  return [...new Set([...snapshot, ...live])];
}

/**
 * 找出画布上所有「生成中」的占位框。
 *
 * 之前占位框是纯图形，一旦生成没走完（切页、刷新、崩溃），它就永久留在画布上，
 * 变成用户看到的那句「正在生成图片...」的空壳。现在每个占位框自带 jobId 和时间戳，
 * 重新进入画布就能决定是接着等还是清掉。
 */
export function listPendingGenerations(
  api: ExcalidrawLike,
): PendingGeneration[] {
  try {
    const out: PendingGeneration[] = [];
    for (const el of api.getSceneElements()) {
      const data = (el as { customData?: Record<string, unknown> }).customData;
      if (!data || data[GENERATING_MARKER] !== true) continue;
      if ((el as { isDeleted?: boolean }).isDeleted) continue;
      const rectId = String((el as { id: string }).id);
      const jobId = typeof data.jobId === "string" ? data.jobId : undefined;
      const clientOperationId =
        typeof data.clientOperationId === "string"
          ? data.clientOperationId
          : undefined;
      const prompt = typeof data.prompt === "string" ? data.prompt : undefined;
      const aspectRatio =
        typeof data.aspectRatio === "string" ? data.aspectRatio : undefined;
      const model = typeof data.model === "string" ? data.model : undefined;
      out.push({
        rectId,
        elementIds: [rectId, `${rectId}-t`],
        x: Number((el as { x?: number }).x ?? 0),
        y: Number((el as { y?: number }).y ?? 0),
        startedAt: Number(data.startedAt ?? 0),
        ...(jobId ? { jobId } : {}),
        ...(clientOperationId ? { clientOperationId } : {}),
        ...(prompt ? { prompt } : {}),
        ...(aspectRatio ? { aspectRatio } : {}),
        ...(model ? { model } : {}),
        ...(data.canReplay === false ? { canReplay: false } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}
