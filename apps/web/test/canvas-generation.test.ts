import { describe, expect, it, vi } from "vitest";

import {
  collectReferenceImages,
  insertGeneratingPlaceholder,
  removeGeneratingPlaceholder,
  resolveSourceIds,
} from "@/lib/canvas-generation";

/**
 * 这些测试锁的是"双击空白生成图片"那条链路的三件事：
 *  1. 占位框真的插进画布，而且结束时能被干净移除（不能留一个空框过夜）；
 *  2. 选中的图片能取出真实像素当参考图（否则生成的图和选中的图毫无关系）；
 *  3. 双击会清空选择，所以来源必须是"点之前"和"现在"的并集。
 */

function fakeApi(elements: any[] = [], files: Record<string, any> = {}) {
  let scene = [...elements];
  return {
    getSceneElements: () => scene,
    getAppState: () => ({ selectedElementIds: {} }),
    getFiles: () => files,
    updateScene: vi.fn((input: { elements: any[] }) => {
      scene = input.elements;
    }),
    // 测试里方便断言
    get current() {
      return scene;
    },
  };
}

const imageElement = (id: string, fileId: string) => ({
  id,
  type: "image",
  fileId,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
});

describe("insertGeneratingPlaceholder", () => {
  it("在落点插入虚线框 + 文字，并锁定不可拖动", () => {
    const api = fakeApi();
    const ph = insertGeneratingPlaceholder(
      api,
      { x: 120, y: 240 },
      "正在生成图片…",
    );

    expect(ph).not.toBeNull();
    expect(api.current).toHaveLength(2);
    const [rect, text] = api.current;
    expect(rect.type).toBe("rectangle");
    expect(rect.x).toBe(120);
    expect(rect.y).toBe(240);
    expect(rect.strokeStyle).toBe("dashed");
    expect(rect.locked).toBe(true);
    expect(text.text).toBe("正在生成图片…");
    expect(text.containerId).toBe(rect.id);
  });

  it("移除占位框后画布恢复原样，不会留下空框", () => {
    const api = fakeApi([{ id: "keep-me", type: "rectangle" }]);
    const ph = insertGeneratingPlaceholder(api, { x: 0, y: 0 }, "…");
    expect(api.current).toHaveLength(3);

    removeGeneratingPlaceholder(api, ph);
    expect(api.current.map((el) => el.id)).toEqual(["keep-me"]);
  });

  it("可以顺带插入替换元素（生成成功后的图片）", () => {
    const api = fakeApi();
    const ph = insertGeneratingPlaceholder(api, { x: 0, y: 0 }, "…");
    removeGeneratingPlaceholder(api, ph, [{ id: "new-image", type: "image" }]);
    expect(api.current.map((el) => el.id)).toEqual(["new-image"]);
  });
});

describe("collectReferenceImages", () => {
  it("按 fileId 从 files map 里取 dataURL", () => {
    const api = fakeApi([imageElement("img-1", "file-1")], {
      "file-1": { dataURL: "data:image/png;base64,AAAA" },
    });
    expect(collectReferenceImages(api, ["img-1"])).toEqual([
      "data:image/png;base64,AAAA",
    ]);
  });

  it("忽略非图片元素与缺失的像素", () => {
    const api = fakeApi(
      [imageElement("img-1", "file-1"), { id: "rect-1", type: "rectangle" }],
      {},
    );
    expect(collectReferenceImages(api, ["img-1", "rect-1"])).toEqual([]);
  });

  it("最多取 3 张，别把整块画布都塞给模型", () => {
    const elements = [1, 2, 3, 4, 5].map((n) =>
      imageElement(`img-${n}`, `file-${n}`),
    );
    const files = Object.fromEntries(
      [1, 2, 3, 4, 5].map((n) => [
        `file-${n}`,
        { dataURL: `data:image/png;base64,${n}` },
      ]),
    );
    const api = fakeApi(elements, files);
    expect(
      collectReferenceImages(
        api,
        elements.map((e) => e.id),
      ),
    ).toHaveLength(3);
  });
});

describe("resolveSourceIds", () => {
  it("合并点之前的选择和当前选择，去重", () => {
    const api = {
      ...fakeApi(),
      getAppState: () => ({ selectedElementIds: { a: true, b: true } }),
    };
    expect(resolveSourceIds(api, ["a", "c"])).toEqual(["a", "c", "b"]);
  });
});
