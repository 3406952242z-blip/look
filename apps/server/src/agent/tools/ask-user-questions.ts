import type { StructuredTool } from "@langchain/core/tools";
import { tool } from "langchain";
import { z } from "zod";

/**
 * Lovart/MCoT-style clarifying questions: the agent asks 1-3 multiple-choice
 * questions BEFORE generating when the brief is ambiguous (size, style,
 * audience, use-case...). The questions are rendered as an interactive card
 * in chat; the user's pick comes back as the next user message, and the
 * agent continues. This tool itself is a pure broadcast — it does not block.
 */
const questionListSchema = z
  .array(
    z.object({
      question: z.string().min(1).describe("要问用户的问题（一句话）"),
      options: z
        .array(z.string().min(1))
        .min(1)
        .max(6)
        .describe("2-6 个可选答案，用户点选其一"),
    }),
  )
  .min(1)
  .max(3)
  .describe("1-3 个关键问题，问完再开始生成");

/**
 * Qwen/OpenAI-compatible tool calling may serialize a nested array argument as
 * a JSON string (often with a leading newline). Normalize it at the tool
 * boundary; rejecting the call here made the model say it had asked questions
 * while no card could exist because the tool never ran.
 */
const questionsInputSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value.trim());
  } catch {
    return value;
  }
}, questionListSchema);

const askQuestionsSchema = z.object({
  questions: questionsInputSchema,
  context: z
    .string()
    .optional()
    .describe("可选：一句话说明为什么要问（会显示在卡片顶部）"),
});

export function createUserQuestionsTool(): StructuredTool {
  return tool(
    async (input) => {
      return {
        summary: `已向用户发送 ${input.questions.length} 个问题，等待回答。用户的回答会作为新消息返回，在此之前不要开始生成。`,
        questions: input.questions,
        ...(input.context ? { context: input.context } : {}),
      };
    },
    {
      name: "ask_user_questions",
      description:
        "生成前的需求澄清（必用）：当用户的需求模糊时——尤其是尺寸/画幅、风格基调、目标受众、用途渠道不明确——先用本工具向用户提问（1-3 个选择题）。用户的点选会作为下一条消息返回，收到回答后再开始生成。不要在信息不足时凭猜测开工。",
      schema: askQuestionsSchema,
    },
  );
}

export type UserQuestionsTool = ReturnType<typeof createUserQuestionsTool>;
