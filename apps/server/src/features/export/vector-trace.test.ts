import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";

import {
  clampColors,
  countFills,
  countPaths,
  traceImage,
} from "./vector-trace.js";

function pngOf(
  draw: (
    ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  ) => void,
) {
  const canvas = createCanvas(240, 240);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 240, 240);
  draw(ctx);
  return canvas.toBuffer("image/png");
}

describe("clampColors", () => {
  it("夹在 2..32，非数字给默认 12", () => {
    expect(clampColors(1)).toBe(2);
    expect(clampColors(999)).toBe(32);
    expect(clampColors(6.4)).toBe(6);
    expect(clampColors("abc")).toBe(12);
    expect(clampColors(undefined)).toBe(12);
  });
});

describe("traceImage", () => {
  it("纯色块 → 少量填充色 + 真实路径", () => {
    const png = pngOf((ctx) => {
      ctx.fillStyle = "#1f4fa8";
      ctx.beginPath();
      ctx.arc(120, 120, 80, 0, Math.PI * 2);
      ctx.fill();
    });
    const result = traceImage(png, "image/png", { maxColors: 6 });
    expect(result.svg).toContain("<svg");
    expect(result.svg).toContain("<path");
    expect(result.colors).toBeGreaterThan(0);
    expect(result.colors).toBeLessThanOrEqual(4);
    expect(result.bytes).toBeGreaterThan(200);
  });

  it("二值模式也能出结果（黑白字标路径）", () => {
    const png = pngOf((ctx) => {
      ctx.fillStyle = "#000000";
      ctx.fillRect(40, 100, 160, 40);
    });
    const result = traceImage(png, "image/png", { binary: true });
    expect(result.svg).toContain("<path");
  });

  it("非图片字节直接报 unsupported_image，不产出半个文件", () => {
    expect(() => traceImage(Buffer.from("not an image"), "text/plain")).toThrow(
      "unsupported_image",
    );
  });
});

describe("countFills", () => {
  it("同一颜色出现多次只算一次", () => {
    expect(
      countFills('<path fill="#fff"/><path fill="#FFF"/><path fill="#abc"/>'),
    ).toBe(2);
  });
});

describe("countPaths", () => {
  it("数 <path 出现次数", () => {
    expect(countPaths('<path d="M0 0"/><path d="M1 1"/><circle/>')).toBe(2);
  });
});
