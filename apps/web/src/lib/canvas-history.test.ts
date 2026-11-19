import { describe, expect, it } from "vitest";

import { createHistory, fingerprintOf } from "./canvas-history";

const el = (id: string, version = 1) => ({ id, version });

describe("fingerprintOf", () => {
  it("相同内容得到相同指纹", () => {
    expect(fingerprintOf([el("a"), el("b")])).toBe(fingerprintOf([el("a"), el("b")]));
  });

  it("version 变了指纹就变", () => {
    expect(fingerprintOf([el("a", 1)])).not.toBe(fingerprintOf([el("a", 2)]));
  });

  it("顺序变了指纹就变（z-index 也是画面的一部分）", () => {
    expect(fingerprintOf([el("a"), el("b")])).not.toBe(fingerprintOf([el("b"), el("a")]));
  });

  it("缺字段的元素不会抛异常", () => {
    expect(() => fingerprintOf([{}, null as never])).not.toThrow();
  });
});

describe("history", () => {
  it("初始状态下不能撤销也不能重做", () => {
    const h = createHistory();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBeNull();
  });

  it("内容没变时不入栈 —— 避免出现点了没反应的空步", () => {
    const h = createHistory();
    expect(h.push([el("a")])).toBe(true);
    expect(h.push([el("a")])).toBe(false);
    expect(h.size).toBe(1);
    expect(h.canUndo).toBe(false);
  });

  it("撤销回到上一格，重做回到下一格", () => {
    const h = createHistory();
    h.push([el("a", 1)], "第一版");
    h.push([el("a", 2)], "第二版");
    expect(h.undo()?.label).toBe("第一版");
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
    expect(h.redo()?.label).toBe("第二版");
    expect(h.canRedo).toBe(false);
  });

  it("撤销后再画新东西，重做分支作废", () => {
    const h = createHistory();
    h.push([el("a", 1)]);
    h.push([el("a", 2)]);
    h.undo();
    expect(h.canRedo).toBe(true);
    h.push([el("a", 3)]);
    expect(h.canRedo).toBe(false);
    expect(h.size).toBe(2);
  });

  it("快照是深拷贝，改原数组不会污染历史", () => {
    const h = createHistory();
    const live = [el("a", 1)];
    h.push(live);
    live.push(el("b", 1));
    expect(h.list()[0]?.elements).toHaveLength(1);
  });

  it("goto 能跳到任意一格，越界返回 null", () => {
    const h = createHistory();
    h.push([el("a", 1)]);
    h.push([el("a", 2)]);
    h.push([el("a", 3)]);
    expect(h.goto(0)?.label).toBe("自动");
    expect(h.index).toBe(0);
    expect(h.goto(99)).toBeNull();
    expect(h.goto(-1)).toBeNull();
  });

  it("超过上限时丢掉中间的旧格，但保留最初一格", () => {
    const h = createHistory({ max: 4 });
    for (let i = 1; i <= 8; i += 1) h.push([el("a", i)]);
    expect(h.size).toBeLessThanOrEqual(4);
    // 最初一格还在 —— 用户还能回到起点
    expect(h.list()[0]?.elements[0]).toEqual(el("a", 1));
    // 指针停在最新一格
    expect(h.index).toBe(h.size - 1);
  });

  it("reset 换画布时清干净", () => {
    const h = createHistory();
    h.push([el("a")]);
    h.push([el("b")]);
    h.reset();
    expect(h.size).toBe(0);
    expect(h.canUndo).toBe(false);
    h.reset([el("c")]);
    expect(h.size).toBe(1);
    expect(h.list()[0]?.label).toBe("打开时");
  });
});