import { describe, expect, it } from "vitest";

import { TOP_NAV_ITEMS } from "../src/lib/nav-items";

/**
 * 侧栏顺序的护栏。
 *
 * 用户的原话是「左侧列表，首页为什么不是第一个」。首页被别的入口挤下去过一次，
 * 所以这里用测试钉死：任何把首页挪走的改动都会红。
 */
describe("侧栏导航顺序", () => {
  it("首页必须是第 0 项", () => {
    expect(TOP_NAV_ITEMS[0]?.href).toBe("/home");
  });

  it("项目必须紧随其后", () => {
    expect(TOP_NAV_ITEMS[1]?.href).toBe("/projects");
  });

  it("工具类入口垫底，不抢目的地位置", () => {
    const toolIndex = TOP_NAV_ITEMS.findIndex((i) => i.href === "/toolbox");
    expect(toolIndex).toBeGreaterThan(3);
  });

  it("每个入口都有唯一 href", () => {
    const hrefs = TOP_NAV_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
