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
/**
 * 模型经常把 elements 写成"数组里再套数组"（`[["a","b","c"]]`）或直接给一个字符串，
 * 严格 schema 会直接抛 ToolInputParsingException，整轮 run 被判失败 ——
 * 用户看到的就是"处理过程中遇到问题，请重试"，而其实只是格式差一层括号。
 *
 * 所以这里接受三种形态并在 handler 里摊平：
 *   ["a","b"]              → a, b
 *   [["a","b"],["c"]]      → a, b, c
 *   "a; b; c"              → a, b, c
 * 注意用 z.union 而不是 z.preprocess：后者会把 schema 变成 ZodEffects，
 * LangChain 拿不到 shape 反而更难校验。
 */
const planElementSchema = z.union([
  z.string().min(1),
  z.array(z.union([z.string().min(1), z.array(z.string().min(1))])),
]);

const planSchema = z.object({
  intent: z.string().min(2).describe("一句话说清这版要解决什么"),
  elements: z
    .union([planElementSchema, planElementSchema.array()])
    .describe("画面里会出现的主要元素，按重要性排序"),
  size: z.string().min(1).describe("画幅，如 1:1 / 4:5 / 16:9"),
  model: z.string().optional().describe("打算用的生图模型（可省略）"),
});

/** 把模型可能给出的任意嵌套形态摊平成去重后的字符串列表（最多 8 条）。 */
function flattenElements(input: unknown): string[] {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      for (const piece of value.split(/[\n；;]+/)) {
        const trimmed = piece.trim();
        if (trimmed) out.push(trimmed);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    }
  };
  walk(input);
  return [...new Set(out)].slice(0, 8);
}

export function createProposePlanTool(): StructuredTool {
  return tool(
    async (input: z.infer<typeof planSchema>) => {
      const elements = flattenElements(input.elements);
      const lines = [
        `意图：${input.intent}`,
        `元素：${elements.length > 0 ? elements.join(" / ") : "（未提供）"}`,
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
        plan: { ...input, elements },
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