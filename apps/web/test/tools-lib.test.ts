import { describe, expect, it } from "vitest";

import {
  hexToRgb,
  hueDistance,
  recolorPixels,
  rgbToHex,
  rgbToHsl,
} from "../src/lib/tools/color";
import { mirrorTile, repeatTile } from "../src/lib/tools/seamless";
import { computeFit, contentBox } from "../src/lib/tools/white-bg";

/** 造一张 w×h 的测试图，颜色由函数决定 */
function makeImage(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      const at = (y * width + x) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = a;
    }
  }
  return { width, height, data };
}

function col(
  img: { width: number; height: number; data: Uint8ClampedArray },
  x: number,
) {
  const out: number[] = [];
  for (let y = 0; y < img.height; y += 1) {
    const at = (y * img.width + x) * 4;
    out.push(img.data[at] ?? 0, img.data[at + 1] ?? 0, img.data[at + 2] ?? 0);
  }
  return out;
}

function row(
  img: { width: number; height: number; data: Uint8ClampedArray },
  y: number,
) {
  const out: number[] = [];
  for (let x = 0; x < img.width; x += 1) {
    const at = (y * img.width + x) * 4;
    out.push(img.data[at] ?? 0, img.data[at + 1] ?? 0, img.data[at + 2] ?? 0);
  }
  return out;
}

describe("四方连续", () => {
  const src = makeImage(4, 3, (x, y) => [x * 40, y * 60, 80, 255]);

  it("输出是原图的两倍宽高", () => {
    const out = mirrorTile(src);
    expect(out.width).toBe(8);
    expect(out.height).toBe(6);
  });

  it("左右边界像素完全相等（横铺不会露缝）", () => {
    const out = mirrorTile(src);
    expect(col(out, 0)).toEqual(col(out, out.width - 1));
  });

  it("上下边界像素完全相等（竖铺不会露缝）", () => {
    const out = mirrorTile(src);
    expect(row(out, 0)).toEqual(row(out, out.height - 1));
  });

  it("平铺 3×3 时每一格的边界仍与邻格一致", () => {
    const tile = mirrorTile(src);
    const repeated = repeatTile(tile, 3);
    expect(repeated.width).toBe(tile.width * 3);
    for (let k = 1; k < 3; k += 1) {
      const boundary = k * tile.width;
      expect(col(repeated, boundary - 1)).not.toEqual([]);
      expect(col(repeated, boundary)).toEqual(
        col(repeated, boundary - tile.width),
      );
    }
  });
});

describe("白底图裁切", () => {
  it("1:1 比例下按留白算出画布与摆放", () => {
    const fit = computeFit({
      srcWidth: 100,
      srcHeight: 50,
      aspect: 1,
      padding: 0.1,
      size: 1000,
    });
    expect(fit.width).toBe(1000);
    expect(fit.height).toBe(1000);
    expect(fit.drawW).toBe(800);
    expect(fit.drawH).toBe(400);
    expect(fit.x).toBe(100);
    expect(fit.y).toBe(300);
  });

  it("4:5 时高度大于宽度", () => {
    const fit = computeFit({
      srcWidth: 400,
      srcHeight: 400,
      aspect: 0.8,
      padding: 0.05,
      size: 1000,
    });
    expect(fit.width).toBe(800);
    expect(fit.height).toBe(1000);
  });

  it("外接框忽略透明像素", () => {
    const img = makeImage(10, 10, (x, y) =>
      x >= 2 && x <= 6 && y >= 3 && y <= 7 ? [255, 0, 0, 255] : [0, 0, 0, 0],
    );
    const box = contentBox(img.data, 10, 10);
    expect(box).toEqual({ x: 2, y: 3, width: 5, height: 5 });
  });
});

describe("换色", () => {
  it("hex 与 rgb 互转", () => {
    expect(hexToRgb("#c0392b")).toEqual({ r: 192, g: 57, b: 43 });
    expect(rgbToHex({ r: 192, g: 57, b: 43 })).toBe("#c0392b");
  });

  it("红色整体换成蓝色，明度层次保留", () => {
    const img = makeImage(2, 2, (x) =>
      x === 0 ? [200, 40, 40, 255] : [140, 30, 30, 255],
    );
    const before = rgbToHsl({ r: 200, g: 40, b: 40 });
    const n = recolorPixels(img.data, {
      from: { r: 200, g: 40, b: 40 },
      to: { r: 30, g: 60, b: 220 },
      hueTolerance: 30,
      lightTolerance: 0.5,
      keepLightness: true,
      keepSaturation: true,
    });
    expect(n).toBe(4);
    const after = rgbToHsl({
      r: img.data[0] ?? 0,
      g: img.data[1] ?? 0,
      b: img.data[2] ?? 0,
    });
    expect(after.h).toBeGreaterThan(180);
    expect(Math.abs(after.l - before.l)).toBeLessThan(0.06);
  });

  it("灰阶像素不会被染色", () => {
    const img = makeImage(1, 1, () => [128, 128, 128, 255]);
    const n = recolorPixels(img.data, {
      from: { r: 128, g: 128, b: 128 },
      to: { r: 0, g: 0, b: 255 },
      hueTolerance: 90,
      lightTolerance: 0.9,
      keepLightness: true,
      keepSaturation: true,
    });
    expect(n).toBe(0);
    expect(img.data[2]).toBe(128);
  });

  it("全透明像素跳过", () => {
    const img = makeImage(1, 1, () => [200, 40, 40, 0]);
    const n = recolorPixels(img.data, {
      from: { r: 200, g: 40, b: 40 },
      to: { r: 0, g: 0, b: 255 },
      hueTolerance: 30,
      lightTolerance: 0.5,
      keepLightness: true,
      keepSaturation: true,
    });
    expect(n).toBe(0);
  });

  it("色相距离走最短弧", () => {
    expect(hueDistance(350, 10)).toBe(20);
    expect(hueDistance(10, 350)).toBe(20);
    expect(hueDistance(0, 180)).toBe(180);
  });
});
