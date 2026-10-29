import type { StructuredTool } from "@langchain/core/tools";
import { tool } from "langchain";
import { z } from "zod";

/**
 * The cost gate, as a card.
 *
 * Image generation is the expensive step, and the most common failure is generating
 * the wrong thing confidently. So the agent states the plan first — intent, elements,
 * size — and the run stops there until the user answers. It reuses the question card
 * that ask_user_questions already renders, so the user gets buttons, not a wall of
 * text, and nothing is charged until they pick.
 */
const planSchema = z.object({
  intent: z.string().min(2).describe("一句话说清这版要解决什么"),
  elements: z
    .array(z.string().min(1))
    .min(1)
    .max(8)
    .describe("画面里会出现的主要元素，按重要性排序"),
  size: z.string().min(1).describe("画幅，如 1:1 / 4:5 / 16:9"),
  model: z.string().optional().describe("打算用的生图模型（可省略）"),
});

export function createProposePlanTool(): StructuredTool {
  return tool(
    async (input: z.infer<typeof planSchema>) => {
      const lines = [
        `意图：${input.intent}`,
        `元素：${input.elements.join(" / ")}`,
        `画幅：${input.size}`,
        ...(input.model ? [`模型：${input.model}`] : []),
      ];
      return {
        summary:
          "方案已发给用户确认。在用户回答之前不要调用 generate_image —— 这一步还没花钱。",
        questions: [
          {
            question: `按这个方案出图？\n${lines.join("\n")}`,
            options: ["按方案生成", "减掉一些元素", "换个方向", "先只做草稿（低精度）"],
          },
        ],
        context: "生成前确认",
        plan: input,
      };
    },
    {
      name: "propose_plan",
      description:
        "生图前把方案摆到用户面前确认（意图/元素/画幅）。一次对话里第一次出图前必须先调用，用户确认后再 generate_image。改稿时如果改动会影响主体结构，也要先问。",
      schema: planSchema,
    },
  );
}