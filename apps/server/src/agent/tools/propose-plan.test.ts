import { describe, expect, it } from "vitest";

import { parseCount } from "./propose-plan.js";

describe("propose_plan 的张数解析", () => {
  it("数字原样取整", () => {
    expect(parseCount(3)).toBe(3);
    expect(parseCount(2.6)).toBe(3);
  });

  it("模型写成 '3 张' 也能读出来", () => {
    expect(parseCount("3 张")).toBe(3);
    expect(parseCount("要 6 张图")).toBe(6);
  });

  it("未给或给不出数字时默认 1 张", () => {
    expect(parseCount(undefined)).toBe(1);
    expect(parseCount("几张看着办")).toBe(1);
  });

  it("夹在 1–8，避免一次要 100 张把额度烧穿", () => {
    expect(parseCount(0)).toBe(1);
    expect(parseCount(-5)).toBe(1);
    expect(parseCount(100)).toBe(8);
    expect(parseCount("99")).toBe(8);
  });
});
