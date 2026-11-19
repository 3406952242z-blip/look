import { describe, expect, it } from "vitest";

import {
  autobackupLabel,
  createAutobackupState,
  markBackedUp,
  shouldBackup,
} from "./canvas-autobackup";

const T0 = 1_700_000_000_000;
const MIN = 60_000;

describe("shouldBackup", () => {
  it("刚打开画布什么都不做", () => {
    expect(shouldBackup(createAutobackupState(), T0)).toBe(false);
  });

  it("只走一两步不存 —— 避免堆一堆空白版本", () => {
    expect(shouldBackup({ steps: 4, lastAt: 0 }, T0)).toBe(false);
    expect(shouldBackup({ steps: 5, lastAt: 0 }, T0)).toBe(true);
  });

  it("攒够 20 步就存", () => {
    expect(shouldBackup({ steps: 19, lastAt: T0 }, T0 + MIN)).toBe(false);
    expect(shouldBackup({ steps: 20, lastAt: T0 }, T0 + MIN)).toBe(true);
  });

  it("时间到了但一步没走，不存 —— 内容没变存它没意义", () => {
    expect(shouldBackup({ steps: 0, lastAt: T0 }, T0 + 60 * MIN)).toBe(false);
  });

  it("步数少但磨了很久，也要存", () => {
    expect(shouldBackup({ steps: 3, lastAt: T0 }, T0 + 4 * MIN)).toBe(false);
    expect(shouldBackup({ steps: 3, lastAt: T0 }, T0 + 6 * MIN)).toBe(true);
  });

  it("阈值可以调", () => {
    expect(shouldBackup({ steps: 3, lastAt: T0 }, T0, { minSteps: 3 })).toBe(true);
    expect(shouldBackup({ steps: 1, lastAt: 0 }, T0, { floorSteps: 1 })).toBe(true);
  });
});

describe("markBackedUp", () => {
  it("备份后计数归零，时间更新", () => {
    const next = markBackedUp({ steps: 25, lastAt: T0 }, T0 + MIN);
    expect(next).toEqual({ steps: 0, lastAt: T0 + MIN });
  });

  it("归零后不会立刻又要求备份", () => {
    const next = markBackedUp({ steps: 25, lastAt: 0 }, T0);
    expect(shouldBackup(next, T0 + 1000)).toBe(false);
  });
});

describe("autobackupLabel", () => {
  it("带月日的可读名字", () => {
    const label = autobackupLabel(new Date(2026, 10, 19, 14, 5).getTime());
    expect(label).toBe("自动备份 11-19 14:05");
  });
});