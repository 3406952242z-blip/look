import type { StructuredTool } from "@langchain/core/tools";
import { type ImageQualityLevel, getImageCreditCost } from "@loomic/shared";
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
  count: z
    .union([z.number(), z.string()])
    .optional()
    .describe("这次要出几张（默认 1，最多 8）"),
  quality: z
    .string()
    .optional()
    .describe("质量档（low/medium/hd/high，可省略）"),
});

/** 把模型可能给出的任意嵌套形态摊平成去重后的字符串列表（最多 8 条）。 */
/** 模型偶尔把 count 写成 "3 张" 或 "3"，统一取第一个整数并夹到 1–8 */
export function parseCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(8, Math.max(1, Math.round(value)));
  }
  if (typeof value === "string") {
    const match = value.match(/\d+/);
    if (match) return Math.min(8, Math.max(1, Number(match[0])));
  }
  return 1;
}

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
      const count = parseCount((input as { count?: unknown }).count);
      const quality =
        typeof input.quality === "string" && input.quality.length > 0
          ? (input.quality as ImageQualityLevel)
          : undefined;

      // 生成前报账。两家竞品都这么做：确认卡上直接显示这次要花多少，
      // 用户才敢把"自动生成"打开。我们原来只说方案、不说钱，等于让用户盲签。
      let estimateText = "";
      try {
        // 与 image-generate 的默认模型保持一致：先看环境变量，再退回内置默认
        const modelForCost =
          input.model ??
          process.env.IMAGE_DEFAULT_MODEL ??
          "black-forest-labs/flux-kontext-pro";
        const perImage = getImageCreditCost(modelForCost, quality ?? "hd");
        const total = perImage * count;
        estimateText = `预计 ${total} 积分（${perImage} × ${count} 张）`;
      } catch {
        // 模型名认不出来就不报价，不要让确认卡因为报价失败而报错
        estimateText = `预计 ${count} 张（模型未知，未报价）`;
      }

      const lines = [
        `意图：${input.intent}`,
        `元素：${elements.length > 0 ? elements.join(" / ") : "（未提供）"}`,
        `画幅：${input.size}`,
        ...(input.model ? [`模型：${input.model}`] : []),
        `数量：${count} 张`,
        estimateText,
      ];
      return {
        summary:
          "方案已发给用户确认。在用户回答之前不要调用 generate_image —— 这一步还没花钱。",
        questions: [
          {
            question: `按这个方案出图？\n${lines.join("\n")}`,
            options: [
              "按方案生成",
              "减掉一些元素",
              "换个方向",
              "先只做草稿（低精度）",
            ],
          },
        ],
        context: "生成前确认",
        plan: { ...input, elements, count, estimatedCredits: estimateText },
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
