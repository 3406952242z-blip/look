import type { FastifyInstance } from "fastify";

import { loadServerEnv } from "../config/env.js";
import type {
  RequestAuthenticator,
  UserSupabaseClient,
} from "../supabase/user.js";

/**
 * Turn a finished conversation into a skill draft.
 *
 * The cheap version of "save as skill" would dump the transcript into skill_content;
 * that produces a skill nobody can reuse. What makes a skill reusable is the part a
 * conversation never states outright: what the task actually was, the order of
 * steps, the constraints that were negotiated along the way ("不要改原图", "字号不小于
 * 12px"), and the corrections the user made. So a model reads the transcript and
 * writes that up as SKILL.md.
 *
 * This route only returns a draft. Nothing is stored until the user edits it and
 * saves through POST /api/skills — a distilled skill that silently lands in the
 * workspace on a wrong guess is worse than no skill.
 */

type ChatRow = {
  role: string;
  content: string | null;
  created_at: string;
};

const SYSTEM_PROMPT = `你在把一段已完成的对话沉淀成可复用的「技能」。技能以后会被另一个 AI 直接执行，所以它必须写成指令，不是总结。

输出严格 JSON，不要 markdown 代码块，不要解释：
{"name":"技能名（2-8个汉字或英文词组）","description":"一句话说明何时该用这个技能，中文，不超过40字","category":"design|generation|code|data|writing|custom","skillContent":"完整的 SKILL.md 文本"}

skillContent 必须是这个结构：
---
name: 英文短横线 slug
description: 一句话，以 "Use when" 开头的英文描述
---

# 中文标题

（这里写一句这个技能解决什么问题的说明，用你自己的话，不要照抄这一行的措辞。）

## 什么时候用
- 具体触发条件，写得让人能判断"这次该不该用"

## 步骤
1. 有序、可执行的动作。写动作，不写"考虑一下""注意一下"。

## 约束
用户在这段对话里纠正过的地方，每一条都写成硬规则（例如"只改这一处，别动其他元素"）。没有就写"无"。

## 常见错误
这次会话里实际踩到的坑，一条一行。

要求：
- 只写这段对话里真实发生过的做法，不要补充通用常识。
- 括号里的说明是给你看的，不要出现在输出里；不要照抄模板的句式。
- 步骤要具体到别人照着能复现（用了什么工具、什么参数、什么顺序）。
- 用户明确表达过的偏好和禁止项，必须进「约束」。
- 全文中文，除了 frontmatter 的 name/description。`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function buildTranscript(rows: ChatRow[], budget = 14000): string {
  const lines: string[] = [];
  for (const row of rows) {
    const text = (row.content ?? "").trim();
    if (!text) continue;
    lines.push(`${row.role === "user" ? "用户" : "助手"}：${text}`);
  }
  const joined = lines.join("\n\n");
  if (joined.length <= budget) return joined;
  // Keep both ends: the opening states the task, the tail holds the corrections.
  const head = joined.slice(0, Math.floor(budget * 0.45));
  const tail = joined.slice(-Math.floor(budget * 0.55));
  return `${head}\n\n…（中间省略）…\n\n${tail}`;
}

function resolveDistillModel(): {
  model: string;
  base: string;
  key: string;
} | null {
  const env = loadServerEnv();
  const requested = (
    process.env.SKILL_DISTILL_MODEL || "dashscope:qwen3.8-flash"
  ).trim();
  if (requested.startsWith("dashscope:")) {
    const key = process.env.QWEN_IMAGE_API_KEY?.trim();
    if (!key) return null;
    return {
      model: requested.slice("dashscope:".length),
      base:
        process.env.DASHSCOPE_API_BASE?.trim() ||
        "https://dashscope.aliyuncs.com/compatible-mode/v1",
      key,
    };
  }
  if (!env.openAIApiBase || !env.openAIApiKey) return null;
  return {
    model: requested.replace(/^openai:/u, ""),
    base: env.openAIApiBase,
    key: env.openAIApiKey,
  };
}

function parseDraft(text: string): {
  name: string;
  description: string;
  category: string;
  skillContent: string;
} {
  const cleaned = text
    .replace(/^```(?:json)?/u, "")
    .replace(/```$/u, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1)
    throw new Error("model returned no JSON object");
  const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
  if (!isRecord(parsed)) throw new Error("model returned a non-object");
  const name = String(parsed.name ?? "").trim();
  const description = String(parsed.description ?? "").trim();
  const category = String(parsed.category ?? "custom").trim();
  const skillContent = String(parsed.skillContent ?? "").trim();
  if (!name || !skillContent)
    throw new Error("model returned an incomplete draft");
  return {
    name: name.slice(0, 60),
    description: description.slice(0, 200),
    category: [
      "design",
      "generation",
      "code",
      "data",
      "writing",
      "custom",
    ].includes(category)
      ? category
      : "custom",
    skillContent,
  };
}

export async function registerSkillDistillRoute(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    createUserClient: (accessToken: string) => UserSupabaseClient;
  },
): Promise<void> {
  app.post("/api/skills/from-session", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: {
          code: "unauthorized",
          message: "Missing or invalid bearer token.",
        },
      });
    }

    const body = request.body;
    const sessionId = isRecord(body) ? String(body.sessionId ?? "") : "";
    if (!/^[0-9a-f-]{36}$/u.test(sessionId)) {
      return reply.code(400).send({
        error: { code: "invalid_request", message: "sessionId is required." },
      });
    }

    const client = options.createUserClient(user.accessToken);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (client as any)
      .from("chat_messages")
      .select("role, content, created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true });

    if (error) {
      return reply.code(500).send({
        error: {
          code: "skill_query_failed",
          message: "Failed to read the session.",
        },
      });
    }

    const rows = (data ?? []) as ChatRow[];
    const assistantTurns = rows.filter(
      (row) => row.role === "assistant" && row.content,
    ).length;
    // Two turns is the product rule (one exchange has no procedure to extract). The
    // override exists so the path can be exercised against a short session.
    const minTurns = Number(process.env.SKILL_DISTILL_MIN_TURNS ?? 2) || 2;
    if (assistantTurns < minTurns) {
      return reply.code(400).send({
        error: {
          code: "session_too_short",
          message: `这段会话还不够长，至少要有 ${minTurns} 轮助手回复才值得沉淀成技能。`,
        },
      });
    }

    const resolved = resolveDistillModel();
    if (!resolved) {
      return reply.code(503).send({
        error: {
          code: "skill_distill_unavailable",
          message:
            "没有可用的模型（QWEN_IMAGE_API_KEY / OPENAI_API_KEY 均未配置）。",
        },
      });
    }

    const transcript = buildTranscript(rows);
    let draft: ReturnType<typeof parseDraft>;
    try {
      const response = await fetch(`${resolved.base}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resolved.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: resolved.model,
          temperature: 0.3,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: `这是要沉淀的对话：\n\n${transcript}` },
          ],
        }),
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 200);
        request.log.error(
          { status: response.status, detail },
          "skill distill failed",
        );
        return reply.code(502).send({
          error: {
            code: "skill_distill_failed",
            message: `模型返回 ${response.status}：${detail}`,
          },
        });
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = payload.choices?.[0]?.message?.content ?? "";
      draft = parseDraft(text);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      return reply.code(502).send({
        error: {
          code: "skill_distill_failed",
          message: `沉淀失败：${message}`,
        },
      });
    }

    return reply
      .code(200)
      .send({ draft, model: resolved.model, turns: assistantTurns });
  });
}
