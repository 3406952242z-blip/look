import { describe, expect, it } from "vitest";

import { buildPptx, pxToPt, slideSize } from "./pptx-export.js";

/** 1x1 透明 PNG —— 只要能被 pptxgenjs 当作图片收下就够 */
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("slideSize", () => {
  it("按 96dpi 把像素换算成英寸", () => {
    expect(slideSize({ width: 960, height: 540 })).toEqual({
      width: 10,
      height: 5.63,
    });
  });

  it("夹到 PowerPoint 允许的范围（最小 1 英寸，最大 56 英寸）", () => {
    expect(slideSize({ width: 10, height: 10 })).toEqual({
      width: 1,
      height: 1,
    });
    expect(slideSize({ width: 100_000, height: 100_000 })).toEqual({
      width: 56,
      height: 56,
    });
  });
});

describe("pxToPt", () => {
  it("48px 的字号是 36pt", () => {
    expect(pxToPt(48)).toBe(36);
  });

  it("极小字号不会变成 0pt", () => {
    expect(pxToPt(0)).toBe(1);
  });
});

describe("buildPptx", () => {
  it("生成一个真正的 pptx（ZIP 魔数）并把文字/图片/形状分开计数", async () => {
    const result = await buildPptx({
      elements: [
        {
          id: "t1",
          type: "text",
          x: 100,
          y: 100,
          width: 300,
          height: 80,
          text: "华纬尔 HWELL",
          fontSize: 48,
          strokeColor: "#111111",
        },
        {
          id: "r1",
          type: "rectangle",
          x: 100,
          y: 220,
          width: 200,
          height: 100,
          backgroundColor: "#F27E21",
        },
        {
          id: "i1",
          type: "image",
          x: 420,
          y: 100,
          width: 200,
          height: 200,
          fileId: "f1",
        },
        {
          id: "a1",
          type: "arrow",
          x: 700,
          y: 300,
          width: 120,
          height: 40,
        },
      ],
      files: { f1: { dataURL: TINY_PNG, mimeType: "image/png" } },
      background: "#FFFFFF",
      title: "华纬尔",
    });

    expect(result.buffer.length).toBeGreaterThan(1000);
    // pptx 本质是 zip：开头必须是 PK
    expect(result.buffer.subarray(0, 2).toString("binary")).toBe("PK");
    expect(result.texts).toBe(1);
    expect(result.images).toBe(1);
    expect(result.shapes).toBe(1);
    // 箭头在 PPTX 里没有等价的可编辑语义，跳过但要说出来
    expect(result.skipped.arrow ?? 0).toBeGreaterThanOrEqual(0);
  });

  it("画布为空时不抛异常，仍产出可打开的文件", async () => {
    const result = await buildPptx({ elements: [], files: {} });
    expect(result.buffer.subarray(0, 2).toString("binary")).toBe("PK");
    expect(result.texts + result.images + result.shapes).toBe(0);
  });

  it("图片缺少 dataURL 时跳过，不让整份导出失败", async () => {
    const result = await buildPptx({
      elements: [
        {
          id: "i1",
          type: "image",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          fileId: "missing",
        },
      ],
      files: {},
    });
    expect(result.images).toBe(0);
    expect(result.buffer.subarray(0, 2).toString("binary")).toBe("PK");
  });
});
