import { describe, expect, it } from "vitest";

import { countByKind, countTextElements, pickSvgElements } from "./svg-export";

describe("countByKind", () => {
  it("区分矢量与位图，跳过已删除", () => {
    const counts = countByKind([
      { type: "rectangle" },
      { type: "text" },
      { type: "image" },
      { type: "image", isDeleted: true },
      { type: "frame" },
    ]);
    expect(counts).toEqual({ vectorCount: 2, imageCount: 1 });
  });
});

describe("pickSvgElements", () => {
  const scene = [
    { id: "a", type: "rectangle" },
    { id: "b", type: "image" },
    { id: "c", type: "text", isDeleted: true },
  ];

  it("没有选中时导出全部存活元素", () => {
    expect(pickSvgElements(scene).map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("有选中时只导出选中的", () => {
    expect(pickSvgElements(scene, ["b"]).map((e) => e.id)).toEqual(["b"]);
  });

  it("选中项全是已删除时退回全部（避免点了没反应）", () => {
    expect(pickSvgElements(scene, ["c"]).map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("countTextElements", () => {
  it("只数有内容的文字元素，跳过已删除与空白", () => {
    expect(
      countTextElements([
        { type: "text", text: "标题" },
        { type: "text", text: "   " },
        { type: "text", text: "删了", isDeleted: true },
        { type: "rectangle" },
      ]),
    ).toBe(1);
  });
});
