/**
 * 导出 PDF：客户最后要的那个格式。
 *
 * 一个元素一页，页序按画布上的视觉顺序（从上到下、从左到右），A4 竖版，
 * 图比页宽就转成横版 —— 提案给人翻的时候，不该让人歪头。
 *
 * 走的是 Excalidraw 自己的 exportToBlob，所以导出效果和画布上看到的一致：
 * 矢量、文字、图片全都在里面，不会出现「导出来跟截图不一样」。
 */
import type { CanvasApiLike, PdfExportResult } from "./pdf-export-types";

const A4_PORTRAIT: [number, number] = [595.28, 841.89];
const MARGIN = 28;

export async function exportCanvasAsPdf(
  api: CanvasApiLike,
  options: { fileNamePrefix?: string } = {},
): Promise<PdfExportResult> {
  const scene = (api.getSceneElements?.() ?? []) as {
    id: string;
    type?: string;
    isDeleted?: boolean;
    x?: number;
    y?: number;
  }[];
  const selectedIds = Object.keys(
    (api.getAppState?.()?.selectedElementIds ?? {}) as Record<string, boolean>,
  );
  const selected = new Set(selectedIds);
  const chosen = scene
    .filter((el) => !el.isDeleted)
    .filter((el) => (selected.size > 0 ? selected.has(el.id) : true))
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));

  if (chosen.length === 0) {
    return { bytes: 0, pages: 0, fileName: "", skipped: 0 };
  }

  const [{ exportToBlob }, { PDFDocument }] = await Promise.all([
    import("@excalidraw/excalidraw"),
    import("pdf-lib"),
  ]);

  const doc = await PDFDocument.create();
  doc.setProducer("Look");
  doc.setCreator("Look canvas");

  let skipped = 0;
  let pages = 0;
  for (const element of chosen) {
    let png: Blob | null = null;
    try {
      png = await exportToBlob({
        elements: [element] as never,
        appState: {
          exportBackground: true,
          viewBackgroundColor: "#ffffff",
        } as never,
        files: (api.getFiles?.() ?? {}) as never,
        mimeType: "image/png",
        exportPadding: 12,
      });
    } catch (error) {
      console.warn("[pdf-export] 这一页渲染失败，跳过", element.id, error);
      skipped += 1;
      continue;
    }
    if (!png || png.size === 0) {
      skipped += 1;
      continue;
    }
    const bytes = new Uint8Array(await png.arrayBuffer());
    const image = await doc.embedPng(bytes);
    const ratio = image.width / image.height;
    const [baseW, baseH] = A4_PORTRAIT;
    const [pageW, pageH] = ratio >= 1 ? [baseH, baseW] : [baseW, baseH];
    const page = doc.addPage([pageW, pageH]);
    const maxW = pageW - MARGIN * 2;
    const maxH = pageH - MARGIN * 2;
    const scale = Math.min(maxW / image.width, maxH / image.height);
    const drawW = image.width * scale;
    const drawH = image.height * scale;
    page.drawImage(image, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
    pages += 1;
  }

  if (pages === 0) {
    return { bytes: 0, pages: 0, fileName: "", skipped };
  }

  const pdf = await doc.save();
  const blob = new Blob([pdf as unknown as BlobPart], {
    type: "application/pdf",
  });
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${(options.fileNamePrefix ?? "look-canvas").replace(/[\\/:*?"<>|]+/g, "-")}-${stamp}.pdf`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return { bytes: blob.size, pages, fileName, skipped };
}
