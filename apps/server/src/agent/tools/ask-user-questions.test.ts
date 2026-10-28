import { describe, expect, it } from "vitest";

import { createUserQuestionsTool } from "./ask-user-questions.js";

const QUESTIONS = [
  { question: "店名是什么？", options: ["巷口面包房", "麦田公司"] },
  { question: "画幅比例？", options: ["3:4", "4:5"] },
];

describe("ask_user_questions", () => {
  it("accepts the normal array form", async () => {
    const tool = createUserQuestionsTool();
    const out = await tool.invoke({ questions: QUESTIONS });
    expect(out).toMatchObject({ questions: QUESTIONS });
  });

  it("normalizes Qwen's JSON-string questions argument", async () => {
    const tool = createUserQuestionsTool();
    const out = await tool.invoke({
      context: "先对齐方向",
      questions: `\n${JSON.stringify(QUESTIONS)}`,
    } as never);
    expect(out).toMatchObject({
      context: "先对齐方向",
      questions: QUESTIONS,
    });
  });
});
