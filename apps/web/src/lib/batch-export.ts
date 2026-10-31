/**
 * 批量导出：把画布上的图片一次性打包成 zip。
 *
 * 对标 TapNow 的「批量下载多选打包」，但把它的两条规则一起实现了：
 *   · 跳过没有实际图像的节点（空占位、生成中、已删除）；
 *   · 同名去重（同一个 fileId 只导出一次）。
 * 客户验收通常是「把这批图发我」，一张张右键另存是最没价值的时间消耗。
 */

import { readSelectedIds } from "./excalidraw-selection";
import { type ZipEntry, createZipBlob } from "./zip";

export type CanvasImageLike = {
  id: string;
  type?: string;
  fileId?: string | null;
  isDeleted?: boolean;
  customData?: { title?: string; label?: string } | null;
};

export type ExportTarget = {
  id: string;
  fileId: string;
  /** 不含扩展名、已清理非法字符 */
  baseName: string;
};

const ILLEGAL = /[\\/:*?"<>|\r\n\t]+/g;

/** 文件名清理：去掉路径分隔符与 Windows 保留字符，控制长度，空名回退到序号 */
export function sanitizeFileName(
  raw: string | undefined,
  index: number,
): string {
  const cleaned = (raw ?? "")
    .replace(ILLEGAL, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return cleaned.length > 0
    ? cleaned
    : `image-${String(index + 1).padStart(2, "0")}`;
}

/**
 * 挑出真正可导出的图片。
 *
 * 优先用选中项；没有选中项时导出全部图片 —— 这是用户最常做的两件事，
 * 不该为了「批量」逼他先一个个点选。
 */
export function pickExportTargets(
  scene: CanvasImageLike[],
  selectionIds: string[] = [],
): ExportTarget[] {
  const selected = new Set(selectionIds);
  const usable = scene.filter(
    (el) =>
      el.type === "image" &&
      !el.isDeleted &&
      typeof el.fileId === "string" &&
      el.fileId.length > 0,
  );

  const candidates = usable.some((el) => selected.has(el.id))
    ? usable.filter((el) => selected.has(el.id))
    : usable;

  const seenFileIds = new Set<string>();
  const targets: ExportTarget[] = [];

  candidates.forEach((el, index) => {
    const fileId = el.fileId!;
    // 同一个文件被复制成多个节点（比如刚做过尺寸派生）时只导出一次
    if (seenFileIds.has(fileId)) return;
    seenFileIds.add(fileId);
    const title = el.customData?.title ?? el.customData?.label;
    targets.push({
      id: el.id,
      fileId,
      baseName: sanitizeFileName(title, index),
    });
  });

  return targets;
}

/** 给导出的文件补上扩展名，并保证包内不重名 */
export function assignFileNames(
  targets: ExportTarget[],
  extension = "png",
): string[] {
  const used = new Set<string>();
  return targets
    .map((target, index) => {
      let name = `${target.baseName}.${extension}`;
      let counter = 2;
      while (used.has(name)) {
        name = `${target.baseName}-${counter}.${extension}`;
        counter += 1;
      }
      used.add(name);
      return name;
    })
    .map((name, i) => name || `image-${i + 1}.png`);
}

export type BatchExportResult = {
  count: number;
  bytes: number;
  fileName: string;
};

/**
 * 执行导出。`api` 用宽松类型，因为这个文件同时被页面和测试使用。
 * 返回结果是给 UI 显示用的，不抛异常 —— 单张失败不该让整批白跑。
 */
export async function exportCanvasImagesAsZip(
  api: {
    getSceneElements?: () => unknown[];
    getSelection?: () => unknown[];
    getAppState?: () =>
      | { selectedElementIds?: Record<string, boolean> }
      | undefined;
    getFiles?: () => Record<string, unknown>;
  },
  options: {
    fileNamePrefix?: string;
    mimeType?: "image/png" | "image/jpeg";
  } = {},
): Promise<BatchExportResult> {
  const scene = (api.getSceneElements?.() ?? []) as CanvasImageLike[];
  const selectionIds = readSelectedIds(api);
  const targets = pickExportTargets(scene, selectionIds);

  if (targets.length === 0) {
    return { count: 0, bytes: 0, fileName: "" };
  }

  const { exportToBlob } = await import("@excalidraw/excalidraw");
  const files = api.getFiles?.() ?? {};
  const names = assignFileNames(
    targets,
    options.mimeType === "image/jpeg" ? "jpg" : "png",
  );
  const entries: ZipEntry[] = [];

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    const element = scene.find((el) => el.id === target.id);
    if (!element) continue;
    try {
      const blob = await exportToBlob({
        elements: [element] as never,
        appState: {
          exportBackground: true,
          viewBackgroundColor: "#ffffff",
        } as never,
        files: files as never,
        mimeType: options.mimeType ?? "image/png",
        exportPadding: 0,
      });
      entries.push({
        name: names[i]!,
        data: new Uint8Array(await blob.arrayBuffer()),
      });
    } catch {
      // 单张导出失败（文件缺失、渲染异常）就跳过，剩下的继续打
    }
  }

  if (entries.length === 0) {
    return { count: 0, bytes: 0, fileName: "" };
  }

  const blob = createZipBlob(entries);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${sanitizeFileName(options.fileNamePrefix, 0)}-${stamp}.zip`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // 立刻 revoke 会让部分浏览器取消下载，延后一拍
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return { count: entries.length, bytes: blob.size, fileName };
}
