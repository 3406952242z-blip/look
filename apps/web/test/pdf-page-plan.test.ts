import { describe, expect, it } from "vitest";

import { A4_PORTRAIT, PDF_MARGIN, planPage } from "../src/lib/pdf-page-plan";

describe("PDF 页面布局", () => {
  it("竖图放 A4 竖版", () => {
    const plan = planPage(800, 1200);
    expect(plan.pageW).toBe(A4_PORTRAIT[0]);
    expect(plan.pageH).toBe(A4_PORTRAIT[1]);
  });

  it("横图自动转横版", () => {
    const plan = planPage(1200, 800);
    expect(plan.pageW).toBe(A4_PORTRAIT[1]);
    expect(plan.pageH).toBe(A4_PORTRAIT[0]);
  });

  it("正方形按横版处理（ratio >= 1）", () => {
    const plan = planPage(1000, 1000);
    expect(plan.pageW).toBeGreaterThan(plan.pageH);
  });

  it("四周留白不小于 PDF_MARGIN", () => {
    for (const [w, h] of [
      [800, 1200],
      [1200, 800],
      [300, 3000],
      [3000, 300],
    ] as const) {
      const plan = planPage(w, h);
      expect(plan.x).toBeGreaterThanOrEqual(PDF_MARGIN - 0.01);
      expect(plan.y).toBeGreaterThanOrEqual(PDF_MARGIN - 0.01);
      expect(plan.x + plan.drawW).toBeLessThanOrEqual(
        plan.pageW - PDF_MARGIN + 0.01,
      );
      expect(plan.y + plan.drawH).toBeLessThanOrEqual(
        plan.pageH - PDF_MARGIN + 0.01,
      );
    }
  });

  it("等比缩放，不拉伸", () => {
    const w = 1600;
    const h = 900;
    const plan = planPage(w, h);
    expect(plan.drawW / plan.drawH).toBeCloseTo(w / h, 5);
  });

  it("图小于可用区域时放大铺满（不被缩在原尺寸）", () => {
    const small = planPage(200, 200);
    const big = planPage(2000, 2000);
    expect(small.drawW).toBeCloseTo(big.drawW, 5);
  });
});
