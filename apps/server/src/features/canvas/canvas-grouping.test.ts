import { describe, expect, it } from "vitest";

import { groupIdForRun } from "./canvas-element-writer.js";

describe("groupIds 按 run 成组", () => {
  it("同一次 run 的产出共享同一个组 id", () => {
    expect(groupIdForRun("run-abc")).toEqual(groupIdForRun("run-abc"));
    expect(groupIdForRun("run-abc")).toEqual(["run-run-abc"]);
  });

  it("不同 run 不共享组 —— 重生成必然是新 run，所以不会覆盖成同一组", () => {
    expect(groupIdForRun("a")).not.toEqual(groupIdForRun("b"));
  });

  it("没有 runId（手动插入、历史数据）时不进任何组", () => {
    expect(groupIdForRun(undefined)).toEqual([]);
    expect(groupIdForRun("")).toEqual([]);
  });
});
