import { readPsd } from "ag-psd";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";

import { buildPsd, planLayers, psdFontName } from "./psd-export.js";

function tinyPngDataURL(): string {
  const png = new PNG({ width: 8, height: 8 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 30;
    png.data[i + 1] = 90;
    png.data[i + 2] = 160;
    png.data[i + 3] = 255;
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

const files = () => ({ f1: { dataURL: tinyPngDataURL(), mimeType: "image/png" } });

describe("planLayers", () => {
  it("文字与图片进入图层，矢量形状被跳过并计数", () => {
    const plan = planLayers([
      { id: "t1", type: "text", text: "标题：春季上新", x: 100, y: 100, width: 200, height: 40 },
      { id: "i1", type: "image", fileId: "f1", x: 100, y: 200, width: 300, height: 200 },
      { id: "r1", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
      { id: "a1", type: "arrow", x: 0, y: 0, width: 10, height: 10 },
      { id: "x1", type: "text", text: "已删除", x: 0, y: 0, width: 10, height: 10, isDeleted: true },
    ]);
    expect(plan.layers.filter((l) => l.kind === "text")).toHaveLength(1);
    expect(plan.layers.filter((l) => l.kind === "image")).toHaveLength(1);
    expect(plan.skipped).toEqual({ rectangle: 1, arrow: 1 });
  });

  it("边界包含所有可导出元素并加留白", () => {
    const plan = planLayers([
      { id: "a", type: "text", text: "上", x: 100, y: 200, width: 100, height: 50 },
      { id: "b", type: "image", fileId: "f1", x: 400, y: 500, width: 100, height: 100 },
    ]);
    expect(plan.bounds.width).toBe(400 + 100 - 100 + 80);
    expect(plan.bounds.height).toBe(500 + 100 - 200 + 80);
  });

  it("同一次 run 的图归成一个组，并保留会员图层", () => {
    const plan = planLayers([
      { id: "g1", type: "image", fileId: "f1", x: 0, y: 0, width: 10, height: 10, groupIds: ["run-abc123"] },
      { id: "g2", type: "image", fileId: "f1", x: 20, y: 0, width: 10, height: 10, groupIds: ["run-abc123"] },
    ]);
    const group = plan.layers.find((l) => l.kind === "group");
    expect(group && group.kind === "group" ? group.childIds.sort() : []).toEqual(["g1", "g2"]);
  });

  it("没有可导出内容时返回空计划", () => {
    const plan = planLayers([{ id: "r", type: "rectangle", x: 0, y: 0, width: 1, height: 1 }]);
    expect(plan.layers).toHaveLength(0);
  });
});

describe("psdFontName", () => {
  it("中文走雅黑，英文按 Excalidraw 的字体枚举", () => {
    expect(psdFontName(1, "中文标题")).toBe("MicrosoftYaHei");
    expect(psdFontName(2, "Heading")).toBe("Helvetica");
    expect(psdFontName(3, "code()")).toBe("CascadiaCode-Regular");
  });
});

describe("buildPsd", () => {
  it("产出可被重新读回的 PSD：文字仍是文字，图片是独立图层", () => {
    const result = buildPsd({
      elements: [
        { id: "t1", type: "text", text: "春季上新", fontSize: 48, strokeColor: "#112233", x: 60, y: 40, width: 260, height: 70 },
        { id: "i1", type: "image", fileId: "f1", x: 60, y: 160, width: 120, height: 120 },
      ],
      files: files(),
      background: "#ffffff",
    });

    expect(result.buffer.length).toBeGreaterThan(1000);
    expect(result.textLayers).toBe(1);
    expect(result.imageLayers).toBe(1);
    expect(result.missingImages).toBe(0);

    const back = readPsd(result.buffer, {
      skipLayerImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });
    expect(back.width).toBe(result.width);
    const names = back.children?.map((layer) => layer.name);
    expect(names).toContain("春季上新");
    expect(names).toContain("背景");
    const textLayer = back.children?.find((layer) => layer.text);
    expect(textLayer?.text?.text).toBe("春季上新");
    expect(textLayer?.text?.style?.fontSize).toBeCloseTo(48, 0);
  });

  it("图片取不到字节时跳过该层，其余照常导出", () => {
    const result = buildPsd({
      elements: [
        { id: "t1", type: "text", text: "只有文字", x: 10, y: 10, width: 100, height: 30 },
        { id: "i1", type: "image", fileId: "missing", x: 10, y: 60, width: 50, height: 50 },
      ],
      files: files(),
    });
    expect(result.textLayers).toBe(1);
    expect(result.imageLayers).toBe(0);
    expect(result.missingImages).toBe(1);
    expect(result.buffer.length).toBeGreaterThan(500);
  });
});
