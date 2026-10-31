import { describe, expect, it } from "vitest";

import { normalizeImageCount } from "./image-generate.js";

describe("generate_image 的张数", () => {
  it("默认一张，数字原样取整", () => {
    expect(normalizeImageCount(undefined)).toBe(1);
    expect(normalizeImageCount(3)).toBe(3);
    expect(normalizeImageCount(2.4)).toBe(2);
  });

  it("'出 3 张' 这种写法也能读出来", () => {
    expect(normalizeImageCount("出 3 张")).toBe(3);
  });

  it("上限 4：再多会撞工具超时，用户看到的是失败而不是部分成功", () => {
    expect(normalizeImageCount(10)).toBe(4);
    expect(normalizeImageCount("99")).toBe(4);
  });

  it("0 或负数按 1 张处理", () => {
    expect(normalizeImageCount(0)).toBe(1);
    expect(normalizeImageCount(-3)).toBe(1);
  });
});
