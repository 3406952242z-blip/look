import { describe, expect, it } from "vitest";

import {
  SIZE_PRESETS,
  computeCropForAspect,
  layoutDerivedPosition,
} from "./derive-sizes";

describe("computeCropForAspect", () => {
  it("横图改 1:1 只裁宽度，高度整幅保留", () => {
    const { crop, width, height } = computeCropForAspect(1600, 900, 1);
    expect(crop.height).toBe(1);
    expect(crop.y).toBe(0);
    expect(crop.width).toBeCloseTo(900 / 1600, 5);
    // 左右各裁一半 → 居中
    expect(crop.x).toBeCloseTo((1 - 900 / 1600) / 2, 5);
    expect(Math.round(width / height)).toBe(1);
  });

  it("竖图改 16:9 只裁高度，宽度整幅保留", () => {
    const { crop } = computeCropForAspect(900, 1600, 16 / 9);
    expect(crop.width).toBe(1);
    expect(crop.x).toBe(0);
    expect(crop.height).toBeCloseTo(900 / (1600 * (16 / 9)), 5);
    expect(crop.y).toBeCloseTo((1 - crop.height) / 2, 5);
  });

  it("比例相同就不裁", () => {
    const { crop } = computeCropForAspect(1200, 1200, 1);
    expect(crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it("每个预设派出来的显示比例都等于预设比例", () => {
    for (const preset of SIZE_PRESETS) {
      const { width, height } = computeCropForAspect(1536, 1024, preset.ratio);
      expect(width / height).toBeCloseTo(preset.ratio, 1);
    }
  });

  it("裁剪框永远落在 [0,1] 内，不会出现负宽或越界", () => {
    for (const preset of SIZE_PRESETS) {
      for (const [w, h] of [
        [1600, 900],
        [900, 1600],
        [1, 1000],
        [1000, 1],
        [7, 7],
      ]) {
        const { crop } = computeCropForAspect(w!, h!, preset.ratio);
        expect(crop.x).toBeGreaterThanOrEqual(0);
        expect(crop.y).toBeGreaterThanOrEqual(0);
        expect(crop.width).toBeGreaterThan(0);
        expect(crop.height).toBeGreaterThan(0);
        expect(crop.x + crop.width).toBeLessThanOrEqual(1.0000001);
        expect(crop.y + crop.height).toBeLessThanOrEqual(1.0000001);
      }
    }
  });

  it("尺寸非法时退回原图，不抛异常", () => {
    const { crop, width, height } = computeCropForAspect(0, 0, 1);
    expect(crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(width).toBe(0);
    expect(height).toBe(0);
  });
});

describe("layoutDerivedPosition", () => {
  const source = { x: 100, y: 200, width: 800, height: 600 };

  it("第一个派生放在源元素右侧，同一行", () => {
    const pos = layoutDerivedPosition(source, [], 0);
    expect(pos.y).toBe(200);
    expect(pos.x).toBe(100 + 800 + 40);
  });

  it("同一行依次右移，累计前面元素宽度与间距", () => {
    const widths = [600, 480, 450];
    const third = layoutDerivedPosition(source, widths, 2);
    expect(third.x).toBe(100 + 800 + 40 + (600 + 40) + (480 + 40));
    expect(third.y).toBe(200);
  });

  it("第 5 个换行，并回到源元素左边缘对齐", () => {
    const widths = [600, 600, 600, 600];
    const fifth = layoutDerivedPosition(source, widths, 4);
    expect(fifth.y).toBe(200 + 600 + 40);
    expect(fifth.x).toBe(100);
  });
});
