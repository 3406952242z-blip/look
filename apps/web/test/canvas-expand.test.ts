import { describe, expect, it } from "vitest";

import {
  computeExpandGeometry,
  expandedAreaRatio,
  parseRatio,
} from "../src/lib/canvas-expand.js";

describe("parseRatio", () => {
  it("认得冒号、x、斜杠三种写法", () => {
    expect(parseRatio("16:9")).toBeCloseTo(16 / 9);
    expect(parseRatio("16x9")).toBeCloseTo(16 / 9);
    expect(parseRatio("16/9")).toBeCloseTo(16 / 9);
  });

  it("容忍空格", () => {
    expect(parseRatio(" 16 : 9 ")).toBeCloseTo(16 / 9);
  });

  it("认不出来就抛错，不要静默给个默认值", () => {
    expect(() => parseRatio("wide")).toThrow();
    expect(() => parseRatio("16:0")).toThrow();
  });
});

describe("computeExpandGeometry", () => {
  it("方图扩 16:9 —— 左右长出来，高度不动", () => {
    const geo = computeExpandGeometry({ width: 1024, height: 1024, targetRatio: "16:9" });
    expect(geo.canvasHeight).toBe(1024);
    expect(geo.canvasWidth).toBe(1820);
    // 原图不缩放
    expect(geo.drawWidth).toBe(1024);
    expect(geo.drawHeight).toBe(1024);
    // 居中
    expect(geo.offsetX).toBe(398);
    expect(geo.offsetY).toBe(0);
  });

  it("宽图扩 1:1 —— 上下长出来，宽度不动", () => {
    const geo = computeExpandGeometry({ width: 1920, height: 1080, targetRatio: "1:1" });
    expect(geo.canvasWidth).toBe(1920);
    expect(geo.canvasHeight).toBe(1920);
    expect(geo.offsetX).toBe(0);
    expect(geo.offsetY).toBe(420);
  });

  it("已经是目标比例就原样返回，不白跑一遍", () => {
    const geo = computeExpandGeometry({ width: 1920, height: 1080, targetRatio: "16:9" });
    expect(geo).toMatchObject({
      canvasWidth: 1920,
      canvasHeight: 1080,
      offsetX: 0,
      offsetY: 0,
      drawWidth: 1920,
      drawHeight: 1080,
    });
  });

  it("比例差 0.4% 以内算同比例（避免 1919x1080 这种被判成要扩）", () => {
    const geo = computeExpandGeometry({ width: 1919, height: 1080, targetRatio: "16:9" });
    expect(geo.canvasWidth).toBe(1919);
    expect(geo.canvasHeight).toBe(1080);
  });

  it("竖图扩 16:9 —— 左右长很多，也照样居中", () => {
    const geo = computeExpandGeometry({ width: 1080, height: 1920, targetRatio: "16:9" });
    expect(geo.canvasHeight).toBe(1920);
    expect(geo.canvasWidth).toBe(3413);
    expect(geo.drawWidth).toBe(1080);
    expect(geo.offsetY).toBe(0);
    expect(geo.offsetX).toBe(Math.round((3413 - 1080) / 2));
  });

  it("超过 maxEdge 时整体等比缩小，比例不跑", () => {
    const geo = computeExpandGeometry({
      width: 4000,
      height: 4000,
      targetRatio: "16:9",
      maxEdge: 4096,
    });
    expect(Math.max(geo.canvasWidth, geo.canvasHeight)).toBeLessThanOrEqual(4096);
    expect(geo.canvasWidth / geo.canvasHeight).toBeCloseTo(16 / 9, 2);
  });

  it("尺寸非法直接抛错", () => {
    expect(() =>
      computeExpandGeometry({ width: 0, height: 100, targetRatio: "1:1" }),
    ).toThrow();
  });
});

describe("expandedAreaRatio", () => {
  it("方图扩 16:9 时新面积约多出 43%", () => {
    const geo = computeExpandGeometry({ width: 1024, height: 1024, targetRatio: "16:9" });
    // 1 - 1024*1024/(1820*1024) ≈ 0.437
    expect(expandedAreaRatio(geo)).toBeCloseTo(0.437, 2);
  });

  it("没扩时是 0", () => {
    const geo = computeExpandGeometry({ width: 1920, height: 1080, targetRatio: "16:9" });
    expect(expandedAreaRatio(geo)).toBe(0);
  });
});