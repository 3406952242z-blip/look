import { describe, expect, it } from "vitest";

import { buildUserMessage, renderBriefBlock } from "./runtime.js";

describe("renderBriefBlock", () => {
  it("空 brief / undefined 一律不注入，避免刷出空标签", () => {
    expect(renderBriefBlock(undefined)).toBeNull();
    expect(renderBriefBlock(null)).toBeNull();
    expect(renderBriefBlock({})).toBeNull();
    expect(
      renderBriefBlock({
        requiredText: [],
        forbiddenText: ["  "],
        brandColors: [],
      }),
    ).toBeNull();
  });

  it("把四类要求渲染成带标签的块", () => {
    const block = renderBriefBlock({
      requiredText: ["星禾造物", "菩提手串"],
      forbiddenText: ["纯英文"],
      brandColors: ["#0B0B0B", "#C9A96E"],
      targetSize: "1080x1080",
    });
    expect(block).not.toBeNull();
    expect(block).toContain("<project_brief>");
    expect(block).toContain("</project_brief>");
    expect(block).toContain("必须出现：星禾造物 / 菩提手串");
    expect(block).toContain("禁止出现：纯英文");
    expect(block).toContain("限定配色：#0B0B0B / #C9A96E");
    expect(block).toContain("目标尺寸：1080x1080");
  });

  it("只填一项时也只出现那一行", () => {
    const block = renderBriefBlock({ requiredText: ["HWELL"] }) ?? "";
    expect(block).toContain("必须出现：HWELL");
    expect(block).not.toContain("禁止出现");
    expect(block).not.toContain("限定配色");
  });

  it("去掉首尾空白并丢弃空串，不让空条目变成『必须出现： 』", () => {
    const block = renderBriefBlock({
      requiredText: ["  华纬尔  ", "   ", ""],
    });
    expect(block).toContain("必须出现：华纬尔");
    expect(block).not.toContain("必须出现： ");
  });
});

describe("buildUserMessage 注入位置", () => {
  it("brief 与 project_style 并存，且都排在用户原话之后（本仓既有约定：原话在前、上下文块在后）", () => {
    const { text } = buildUserMessage(
      "做一个 logo",
      [],
      undefined,
      [],
      undefined,
      null,
      "极简黑白",
      { requiredText: ["星禾造物"] },
    );
    const promptAt = text.indexOf("做一个 logo");
    const styleAt = text.indexOf("<project_style>");
    const briefAt = text.indexOf("<project_brief>");
    expect(promptAt).toBe(0);
    expect(styleAt).toBeGreaterThan(promptAt);
    expect(briefAt).toBeGreaterThan(styleAt);
  });

  it("没有 brief 时消息里不出现 project_brief 标签", () => {
    const { text } = buildUserMessage("做一个 logo", []);
    expect(text).not.toContain("<project_brief>");
  });
});
