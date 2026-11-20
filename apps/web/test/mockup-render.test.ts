import { describe, expect, it } from "vitest";

import {
  applyHomography,
  homographyFromUnitSquare,
} from "../src/lib/mockup-render";

const near = (a: number, b: number, tol = 1e-6): boolean => Math.abs(a - b) <= tol;

const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

describe("单应矩阵", () => {
  it("单位正方形四角精确映射到目标四点（必要不充分，但这是底线）", () => {
    // 名片模板的实际坐标：四条边长度不等，是真正的透视四边形
    const quad = [
      { x: 520, y: 380 },
      { x: 1210, y: 300 },
      { x: 1250, y: 720 },
      { x: 560, y: 800 },
    ];
    const h = homographyFromUnitSquare(quad);
    CORNERS.forEach(([u, v], i) => {
      const p = applyHomography(h, u, v);
      expect(near(p.x, quad[i]!.x, 1e-4)).toBe(true);
      expect(near(p.y, quad[i]!.y, 1e-4)).toBe(true);
    });
  });

  it("矩形（无透视）退化成纯缩放，透视项为 0", () => {
    const quad = [
      { x: 100, y: 100 },
      { x: 900, y: 100 },
      { x: 900, y: 700 },
      { x: 100, y: 700 },
    ];
    const h = homographyFromUnitSquare(quad);
    // g、h 为 0 意味着没有透视压缩 —— 这种情况下仿射变换就够，但同一套代码能处理两种
    expect(near(h[6], 0, 1e-9)).toBe(true);
    expect(near(h[7], 0, 1e-9)).toBe(true);
    expect(near(h[0], 800, 1e-6)).toBe(true); // x 方向缩放
    expect(near(h[4], 600, 1e-6)).toBe(true); // y 方向缩放
    expect(near(h[2], 100, 1e-6)).toBe(true); // x 平移
    expect(near(h[5], 100, 1e-6)).toBe(true); // y 平移
  });

  it("透视四边形下，纵向等分线在目标上是非等距的（仿射做不到这一点）", () => {
    // 上底 1000 宽、下底 600 宽的梯形 —— 透视压缩体现在纵向，横向反而等距。
    // 这个"方向"很容易搞错：曾经按横向断言，结果矩阵是对的、测试是错的。
    const quad = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 700, y: 600 },
      { x: 100, y: 600 },
    ];
    const h = homographyFromUnitSquare(quad);
    expect(near(h[7]!, 0, 1e-9)).toBe(false); // 确实带透视项

    // 沿 u=0.5 这条竖线，看 v=0.25 / 0.5 / 0.75 的 y 间隔
    const a = applyHomography(h, 0.5, 0.25);
    const b = applyHomography(h, 0.5, 0.5);
    const c = applyHomography(h, 0.5, 0.75);

    // 退化成仿射时三段必然等距；真透视下上疏下密
    expect(near(b.y - a.y, c.y - b.y, 1)).toBe(false);
    expect(b.y - a.y).toBeGreaterThan(c.y - b.y);
    expect(a.y).toBeLessThan(b.y);
    expect(b.y).toBeLessThan(c.y);
  });

  it("对角线的交点上，(0.5,0.5) 落在四边形对角线交点（单应保直线）", () => {
    const quad = [
      { x: 0, y: 0 },
      { x: 1000, y: 100 },
      { x: 900, y: 700 },
      { x: 200, y: 600 },
    ];
    const h = homographyFromUnitSquare(quad);
    const mid = applyHomography(h, 0.5, 0.5);
    // 手算对角线交点
    const [p0, p1, p2, p3] = quad as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const intersect = lineIntersection(p0, p2, p1, p3);
    expect(near(mid.x, intersect.x, 1e-4)).toBe(true);
    expect(near(mid.y, intersect.y, 1e-4)).toBe(true);
  });

  it("退化四点（三个共线）抛错，而不是返回一个歪矩阵", () => {
    // 静默返回错矩阵的后果是：用户看到一张被压成一条线的图，且不知道哪里错了
    expect(() =>
      homographyFromUnitSquare([
        { x: 0, y: 0 },
        { x: 100, y: 100 },
        { x: 200, y: 200 },
        { x: 300, y: 300 },
      ]),
    ).toThrow(/退化/);
  });

  it("三点非四点的输入直接拒绝", () => {
    expect(() => homographyFromUnitSquare([{ x: 0, y: 0 }])).toThrow(/4 个点/);
  });
});

function lineIntersection(
  a1: { x: number; y: number },
  a2: { x: number; y: number },
  b1: { x: number; y: number },
  b2: { x: number; y: number },
): { x: number; y: number } {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const den = dax * dby - day * dbx;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / den;
  return { x: a1.x + dax * t, y: a1.y + day * t };
}