/**
 * PDF 页面布局：纯函数，不碰 pdf-lib，方便单测。
 *
 * 规则：A4 竖版；图比页宽就转横版（提案给人翻的时候不该让人歪头）；
 * 四周 28pt 边距，等比居中。
 */

export const A4_PORTRAIT: [number, number] = [595.28, 841.89];
export const PDF_MARGIN = 28;

export type PagePlan = {
  pageW: number;
  pageH: number;
  drawW: number;
  drawH: number;
  x: number;
  y: number;
};

export function planPage(imageW: number, imageH: number): PagePlan {
  const [baseW, baseH] = A4_PORTRAIT;
  const ratio = imageW / imageH;
  const [pageW, pageH] = ratio >= 1 ? [baseH, baseW] : [baseW, baseH];
  const maxW = pageW - PDF_MARGIN * 2;
  const maxH = pageH - PDF_MARGIN * 2;
  const scale = Math.min(maxW / imageW, maxH / imageH);
  const drawW = imageW * scale;
  const drawH = imageH * scale;
  return {
    pageW,
    pageH,
    drawW,
    drawH,
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
  };
}
