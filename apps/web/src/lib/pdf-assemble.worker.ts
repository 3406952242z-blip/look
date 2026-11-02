/**
 * PDF 组装 Worker。
 *
 * 为什么搬到 Worker：pdf-lib 的 embedPng → addPage → drawImage → save 是纯 CPU，
 * 在主线程上实测单帧阻塞 1.9–2.7 秒（真机 1 个元素的画布）。它在 Worker 里跑，
 * 主线程就只剩 Excalidraw 的 exportToBlob（约 0.9 秒，那个必须留在主线程）。
 *
 * 只收「已经渲染好的 PNG 字节」，不碰 DOM —— worker 里没有 DOM。
 */
import { PDFDocument } from "pdf-lib";

import { planPage } from "./pdf-page-plan";

export type AssemblePage = {
  bytes: ArrayBuffer;
  width: number;
  height: number;
};

export type AssembleRequest = { id: number; pages: AssemblePage[] };
export type AssembleResponse =
  | { id: number; ok: true; pdf: ArrayBuffer }
  | { id: number; ok: false; error: string };

self.onmessage = async (event: MessageEvent<AssembleRequest>) => {
  const { id, pages } = event.data;
  try {
    const doc = await PDFDocument.create();
    doc.setProducer("Look");
    doc.setCreator("Look canvas");

    for (const page of pages) {
      const image = await doc.embedPng(new Uint8Array(page.bytes));
      const plan = planPage(image.width, image.height);
      const pageRef = doc.addPage([plan.pageW, plan.pageH]);
      pageRef.drawImage(image, {
        x: plan.x,
        y: plan.y,
        width: plan.drawW,
        height: plan.drawH,
      });
    }

    const bytes = await doc.save();
    const pdf = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const response: AssembleResponse = { id, ok: true, pdf };
    (self as unknown as Worker).postMessage(response, [pdf]);
  } catch (error) {
    const response: AssembleResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    (self as unknown as Worker).postMessage(response);
  }
};
