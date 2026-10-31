import { tool } from "langchain";
import { z } from "zod";

/**
 * Lets the agent record a durable fact about the user mid-conversation.
 *
 * Only for things that will still be true next month: how they work, what they like,
 * who they are. Anything task-specific belongs in the conversation, not in memory —
 * a memory that goes stale is worse than none.
 */
export function createSaveMemoryTool(deps: {
  createUserClient: (accessToken: string) => any;
}) {
  return tool(
    async (
      input: {
        kind: "background" | "aesthetic" | "collab" | "asset";
        content: string;
      },
      config,
    ) => {
      const accessToken = (config as any)?.configurable?.access_token as
        | string
        | undefined;
      const userId = (config as any)?.configurable?.user_id as
        | string
        | undefined;
      if (!accessToken || !userId) {
        return JSON.stringify({ ok: false, error: "no_identity" });
      }
      const client = deps.createUserClient(accessToken);
      const { error } = await client.from("agent_memories").insert({
        user_id: userId,
        kind: input.kind,
        content: input.content.trim(),
        source: "conversation",
        scope: "global",
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({
        ok: true,
        message: `已记住（${input.kind}）：${input.content.trim()}。用户可以在「记忆」页修改或删除。`,
      });
    },
    {
      name: "save_memory",
      description:
        "记住一条长期有用的用户信息（背景/审美偏好/协作方式/常用素材）。只在用户明确表达或要求记住时调用，一次一条，一句话说完。任务细节不要存。",
      schema: z.object({
        kind: z
          .enum(["background", "aesthetic", "collab", "asset"])
          .describe(
            "background=身份背景, aesthetic=审美偏好, collab=希望被怎样协作, asset=常用素材",
          ),
        content: z
          .string()
          .min(2)
          .max(300)
          .describe("一句话，具体可复用，不要空话"),
      }),
    },
  );
}
