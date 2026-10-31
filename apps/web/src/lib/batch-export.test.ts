import { describe, expect, it } from "vitest";

import {
  assignFileNames,
  pickExportTargets,
  sanitizeFileName,
} from "./batch-export";

describe("sanitizeFileName", () => {
  it("去掉路径分隔符与 Windows 保留字符", () => {
    expect(sanitizeFileName('a/b:c*d?e"f<g>h|i', 0)).toBe("a-b-c-d-e-f-g-h-i");
  });

  it("空名回退到两位序号", () => {
    expect(sanitizeFileName(undefined, 0)).toBe("image-01");
    expect(sanitizeFileName("   ", 4)).toBe("image-05");
  });

  it("超长名被截断到 60 字符", () => {
    expect(sanitizeFileName("x".repeat(120), 0).length).toBe(60);
  });
});

describe("pickExportTargets", () => {
  const scene = [
    { id: "a", type: "image", fileId: "f1", customData: { title: "阅读角" } },
    {
      id: "b",
      type: "image",
      fileId: "f1",
      customData: { title: "阅读角副本" },
    }, // 同文件
    { id: "c", type: "image", fileId: "f2" },
    { id: "d", type: "image", fileId: null }, // 生成中/空占位
    { id: "e", type: "image", fileId: "f3", isDeleted: true }, // 已删除
    { id: "f", type: "rectangle" }, // 不是图片
  ];

  it("没有选中项时导出全部可用图片，跳过空与已删除", () => {
    const targets = pickExportTargets(scene);
    expect(targets.map((t) => t.id)).toEqual(["a", "c"]);
  });

  it("同一文件被复制成多节点时只导出一次", () => {
    const targets = pickExportTargets(scene);
    expect(targets.filter((t) => t.fileId === "f1")).toHaveLength(1);
  });

  it("有选中项时只导出选中的", () => {
    const targets = pickExportTargets(scene, ["c"]);
    expect(targets.map((t) => t.id)).toEqual(["c"]);
  });

  it("选中项里没有可导出图片时退回全部（避免点了按钮什么都不发生）", () => {
    const targets = pickExportTargets(scene, ["f"]);
    expect(targets.map((t) => t.id)).toEqual(["a", "c"]);
  });
});

describe("assignFileNames", () => {
  it("补扩展名并保证包内不重名", () => {
    const names = assignFileNames(
      [
        { id: "1", fileId: "f1", baseName: "主图" },
        { id: "2", fileId: "f2", baseName: "主图" },
      ],
      "png",
    );
    expect(names).toEqual(["主图.png", "主图-2.png"]);
  });

  it("jpeg 用 jpg 扩展名", () => {
    expect(
      assignFileNames([{ id: "1", fileId: "f", baseName: "a" }], "jpg"),
    ).toEqual(["a.jpg"]);
  });
});
