/**
 * 导出 PDF：客户最后要的那个格式。
 *
 * 一元素一页，页序按画布视觉顺序（上到下、左到右），A4，宽图自动转横版。
 *
 * 分工（这是这版的重点）：
 *   主线程 —— exportToBlob 光栅化（必须有 DOM，只能在主线程），约 0.9s
 *   Worker  —— pdf-lib 组装（embedPng → addPage → drawImage → save），纯 CPU
 * 之前两件事都在主线程，实测单帧阻塞 1.9–2.7 秒；挪走组装之后主线程只剩光栅化那段。
 *
 * Worker 起不来就退回主线程组装：宁可慢，不能导不出。
 */
import type { AssemblePage, AssembleResponse } from "./pdf-assemble.worker";
import type { CanvasApiLike, PdfExportResult } from "./pdf-export-types";

/** 在 Worker 里组装；失败返回 null，由调用方退回主线程 */
async function assembleInWorker(
  pages: AssemblePage[],
): Promise<Uint8Array | null> {
  if (typeof Worker === "undefined") return null;
  let created: Worker;
  try {
    created = new Worker(new URL("./pdf-assemble.worker.ts", import.meta.url));
  } catch (error) {
    console.warn("[pdf-export] Worker 起不来，退回主线程", error);
    return null;
  }
  const worker = created;

  return await new Promise<Uint8Array | null>((resolve) => {
    const id = Date.now();
    const done = (value: Uint8Array | null) => {
      worker.terminate();
      resolve(value);
    };
    worker.onmessage = (event: MessageEvent<AssembleResponse>) => {
      if (event.data.id !== id) return;
      if (!event.data.ok) {
        console.warn(
          "[pdf-export] Worker 组装失败，退回主线程",
          event.data.error,
        );
        done(null);
        return;
      }
      done(new Uint8Array(event.data.pdf));
    };
    worker.onerror = (event) => {
      console.warn("[pdf-export] Worker 出错，退回主线程", event.message);
      done(null);
    };
    // 传 buffer 而不是拷贝，大图省一次内存复制
    worker.postMessage(
      { id, pages },
      pages.map((page) => page.bytes),
    );
  });
}

/** 主线程兜底：逻辑与 worker 完全一致 */
async function assembleOnMainThread(
  pages: AssemblePage[],
): Promise<Uint8Array> {
  const [{ PDFDocument }, { planPage }] = await Promise.all([
    import("pdf-lib"),
    import("./pdf-page-plan"),
  ]);
  const doc = await PDFDocument.create();
  doc.setProducer("Look");
  doc.setCreator("Look canvas");
  for (const page of pages) {
    const image = await doc.embedPng(new Uint8Array(page.bytes));
    const plan = planPage(image.width, image.height);
    const ref = doc.addPage([plan.pageW, plan.pageH]);
    ref.drawImage(image, {
      x: plan.x,
      y: plan.y,
      width: plan.drawW,
      height: plan.drawH,
    });
  }
  return await doc.save();
}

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

  const { exportToBlob } = await import("@excalidraw/excalidraw");

  // 第一阶段（主线程，必须有 DOM）：逐元素光栅化成 PNG
  const pages: AssemblePage[] = [];
  let skipped = 0;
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
    pages.push({
      bytes: await png.arrayBuffer(),
      width: 0,
      height: 0,
    });
  }

  if (pages.length === 0) {
    return { bytes: 0, pages: 0, fileName: "", skipped };
  }

  // 第二阶段（Worker）：组装 PDF
  const assembled =
    (await assembleInWorker(pages)) ?? (await assembleOnMainThread(pages));

  const blob = new Blob([assembled as unknown as BlobPart], {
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

  return { bytes: blob.size, pages: pages.length, fileName, skipped };
}
