import { describe, expect, it } from "vitest";

import { readSelectedElements, readSelectedIds } from "./excalidraw-selection";

const api = (
  selected: Record<string, boolean>,
  scene: { id: string; isDeleted?: boolean }[],
) => ({
  getAppState: () => ({ selectedElementIds: selected }),
  getSceneElements: () => scene,
});

describe("readSelectedIds", () => {
  it("只取被选中的（值为 true 的键）", () => {
    expect(readSelectedIds(api({ a: true, b: false }, []))).toEqual(["a"]);
  });

  it("没有 appState 或没有选中时返回空数组，而不是抛错", () => {
    expect(readSelectedIds({})).toEqual([]);
    expect(readSelectedIds(api({}, []))).toEqual([]);
  });
});

describe("readSelectedElements", () => {
  it("按场景顺序返回选中的存活元素", () => {
    const result = readSelectedElements(
      api({ b: true }, [
        { id: "a" },
        { id: "b" },
        { id: "c", isDeleted: true },
      ]),
    );
    expect(result.map((el) => el.id)).toEqual(["b"]);
  });

  it("选中的元素已被删除时不算选中", () => {
    expect(
      readSelectedElements(api({ c: true }, [{ id: "c", isDeleted: true }])),
    ).toEqual([]);
  });
});
