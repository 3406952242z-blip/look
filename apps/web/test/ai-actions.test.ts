import { describe, expect, it } from "vitest";

import {
  AI_ACTIONS,
  defaultChoice,
  getAiAction,
  type AiActionId,
} from "../src/lib/ai-actions.js";

describe("AI_ACTIONS 定义", () => {
  it("五个操作齐全", () => {
    const ids = AI_ACTIONS.map((a) => a.id).sort();
    expect(ids).toEqual(["angles", "expand", "mockup", "relight", "remove-bg"]);
  });

  it("每个操作都有中英名称和一句限制说明", () => {
    for (const a of AI_ACTIONS) {
      expect(a.zh.length).toBeGreaterThan(0);
      expect(a.en.length).toBeGreaterThan(0);
      expect(a.hintZh.length).toBeGreaterThan(10);
      expect(a.hintEn.length).toBeGreaterThan(10);
    }
  });

  it("走 edit 的操作必须能拼出 prompt", () => {
    for (const a of AI_ACTIONS.filter((x) => x.engine === "edit")) {
      expect(typeof a.buildPrompt).toBe("function");
    }
  });

  it("带参数的操作，默认选择能覆盖所有参数", () => {
    for (const a of AI_ACTIONS) {
      const choice = defaultChoice(a);
      for (const p of a.params) {
        expect(choice[p.key]).toBeTruthy();
      }
    }
  });
});

describe("buildPrompt 质量", () => {
  it("改视角把选项翻成英文塞进指令", () => {
    const a = getAiAction("angles")!;
    const prompt = a.buildPrompt!({ angle: "high" })!;
    expect(prompt).toContain("High angle looking down");
    // 必须明确禁止重新设计，否则模型会自由发挥
    expect(prompt.toLowerCase()).toContain("do not redesign");
  });

  it("改视角的每个机位都能对上，不会静默退化成默认值", () => {
    const a = getAiAction("angles")!;
    const opts = a.params[0]!.options;
    for (const o of opts) {
      const prompt = a.buildPrompt!({ angle: o.value })!;
      expect(prompt).toContain(o.en);
    }
  });

  it("重打光强调几何不动", () => {
    const a = getAiAction("relight")!;
    const prompt = a.buildPrompt!({ light: "overcast" })!;
    expect(prompt).toContain("Overcast diffused daylight");
    expect(prompt.toLowerCase()).toContain("geometry");
  });

  it("扩图把两边和画幅都写进指令", () => {
    const a = getAiAction("expand")!;
    const prompt = a.buildPrompt!({ ratio: "16:9", direction: "both" }, {
      sides: "left and right margins",
      ratio: "16:9",
    })!;
    expect(prompt).toContain("left and right margins");
    expect(prompt).toContain("16:9");
    // 原像素不能动，这是扩图唯一不能妥协的点
    expect(prompt.toLowerCase()).toContain("original pixels");
  });

  it("样机保护产品本身：不许改文字商标", () => {
    const a = getAiAction("mockup")!;
    const prompt = a.buildPrompt!({ surface: "marble", shadow: "long-cast" })!;
    expect(prompt).toContain("White marble slab");
    expect(prompt).toContain("long cast shadow");
    expect(prompt.toLowerCase()).toContain("pixel-accurate");
    expect(prompt.toLowerCase()).toContain("do not invent copy");
  });

  it("样机的三种投影都能区分开", () => {
    const a = getAiAction("mockup")!;
    const soft = a.buildPrompt!({ surface: "wall", shadow: "soft-contact" })!;
    const long = a.buildPrompt!({ surface: "wall", shadow: "long-cast" })!;
    const none = a.buildPrompt!({ surface: "wall", shadow: "none" })!;
    expect(soft).toContain("soft contact shadow");
    expect(long).toContain("long cast shadow");
    expect(none).toContain("no shadow");
    expect(soft).not.toBe(long);
  });

  it("抠图不需要 prompt，走专用端点", () => {
    const a = getAiAction("remove-bg")!;
    expect(a.engine).toBe("endpoint");
    expect(a.buildPrompt).toBeUndefined();
  });
});

describe("getAiAction", () => {
  it("找不到返回 undefined 而不是抛错", () => {
    expect(getAiAction("nope" as AiActionId)).toBeUndefined();
  });
});