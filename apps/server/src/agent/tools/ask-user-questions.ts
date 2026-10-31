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
  .max(4)
  .describe("1-3 个关键问题，问完再开始生成");

/**
 * The schema must stay a plain object.
 *
 * A z.preprocess/z.transform wrapper makes the schema a ZodEffects, and LangChain
 * cannot turn ZodEffects into the JSON Schema it sends with the model request —
 * the whole run dies with "Transforms cannot be represented in JSON Schema", which
 * is what produced the generic "处理过程中遇到问题" reply. Normalization therefore
 * happens inside the handler instead: some OpenAI-compatible backends serialize a
 * nested array argument as a JSON string (often with a leading newline).
 */
function normalizeQuestions(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value.trim());
  } catch {
    return value;
  }
}

/**
 * A union, not a transform.
 *
 * LangChain validates the model's arguments against this schema *before* the handler
 * runs, so normalizing inside the handler alone is unreachable — the call is rejected
 * first. But a ZodEffects breaks JSON-Schema conversion, which kills the whole run.
 * `z.union` satisfies both: it becomes `anyOf` in JSON Schema, and it still lets an
 * OpenAI-compatible backend pass the array as a JSON string, which the handler then
 * parses. Both failure modes have been seen in this app; this is the shape that works
 * for both.
 */
const questionsArgSchema = z.union([
  questionListSchema,
  z.string().describe("问题数组的 JSON 字符串形式（部分后端会这样传）"),
]);

const askQuestionsSchema = z.object({
  questions: questionsArgSchema,
  context: z
    .string()
    .optional()
    .describe("可选：一句话说明为什么要问（会显示在卡片顶部）"),
});

export function createUserQuestionsTool(): StructuredTool {
  return tool(
    async (rawInput) => {
      const questions = questionListSchema.parse(
        normalizeQuestions(rawInput.questions),
      );
      return {
        summary: `已向用户发送 ${questions.length} 个问题，等待回答。用户的回答会作为新消息返回，在此之前不要开始生成。`,
        questions,
        ...(rawInput.context ? { context: rawInput.context } : {}),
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
