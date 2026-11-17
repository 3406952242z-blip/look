import type { FastifyInstance } from "fastify";

// ---------------------------------------------------------------------------
// 模型接口体检
//
// 为什么需要它：可用模型列表只反映「有没有配 key」，不反映「key 还能不能用」。
// 中转站的 key 会在某个时刻失效，界面却仍把这 12 个模型标成可用 —— 用户点下去
// 生成失败，看起来像产品坏了，其实是 key 过期。
//
// 这里对每个已配置的供应商打一次轻量请求（列模型 / 一次 1 token 的对话），
// 结果在内存里缓存 10 分钟，前端拿到的就是「刚才真的通没通」。
// ---------------------------------------------------------------------------

const CACHE_TTL_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 12_000;

type ProviderStatus = {
  id: string;
  label: string;
  /** 配了没过期 / 已失效 / 没配 key / 超时连不上 */
  state: "ok" | "invalid_key" | "not_configured" | "unreachable";
  detail: string;
  checkedAt: string;
};

let cache: { at: number; list: ProviderStatus[] } | null = null;

function envValue(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

async function probeEndpoint(
  url: string,
  key: string,
): Promise<{ state: ProviderStatus["state"]; detail: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${key}`, accept: "application/json" },
      signal: controller.signal,
    });
    if (response.ok) {
      return { state: "ok", detail: `HTTP ${response.status}` };
    }
    if (response.status === 401 || response.status === 403) {
      return { state: "invalid_key", detail: `key 被拒（HTTP ${response.status}）` };
    }
    return { state: "unreachable", detail: `HTTP ${response.status}` };
  } catch (error) {
    const aborted = (error as Error)?.name === "AbortError";
    return {
      state: "unreachable",
      detail: aborted ? "12 秒无响应" : "连不上",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function registerProviderHealthRoutes(app: FastifyInstance) {
  app.get("/api/provider-health", async (_request, reply) => {
    const force = (_request.query as { refresh?: string })?.refresh === "1";
    if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
      return reply.send({ providers: cache.list, cached: true, checkedAt: new Date(cache.at).toISOString() });
    }

    const checks: Promise<ProviderStatus>[] = [];
    const now = new Date().toISOString();

    const qwenKey = envValue("QWEN_IMAGE_API_KEY", "DASHSCOPE_API_KEY");
    const qwenBase =
      envValue("DASHSCOPE_API_BASE") ??
      "https://maas.qianwenaiapi.com/compatible-mode/v1";
    checks.push(
      (async () => {
        if (!qwenKey) {
          return {
            id: "qwen",
            label: "千问 / DashScope",
            state: "not_configured" as const,
            detail: "没配 QWEN_IMAGE_API_KEY",
            checkedAt: now,
          };
        }
        const result = await probeEndpoint(`${qwenBase}/models`, qwenKey);
        return { id: "qwen", label: "千问 / DashScope", ...result, checkedAt: now };
      })(),
    );

    const openaiKey = envValue("OPENAI_API_KEY");
    const openaiBase = envValue("OPENAI_API_BASE") ?? "https://api.openai.com/v1";
    checks.push(
      (async () => {
        if (!openaiKey) {
          return {
            id: "openai",
            label: "OpenAI 兼容（含中转站）",
            state: "not_configured" as const,
            detail: "没配 OPENAI_API_KEY",
            checkedAt: now,
          };
        }
        const result = await probeEndpoint(`${openaiBase}/models`, openaiKey);
        return {
          id: "openai",
          label: "OpenAI 兼容（含中转站）",
          ...result,
          checkedAt: now,
        };
      })(),
    );

    const geminiKey = envValue("GEMINI_IMAGE_API_KEY");
    const geminiBase = envValue("GEMINI_IMAGE_API_BASE");
    checks.push(
      (async () => {
        if (!geminiKey || !geminiBase) {
          return {
            id: "gemini",
            label: "Gemini 图像（中转）",
            state: "not_configured" as const,
            detail: "没配 GEMINI_IMAGE_API_KEY / BASE",
            checkedAt: now,
          };
        }
        const result = await probeEndpoint(`${geminiBase}/models`, geminiKey);
        return { id: "gemini", label: "Gemini 图像（中转）", ...result, checkedAt: now };
      })(),
    );

    const list = await Promise.all(checks);
    cache = { at: Date.now(), list };
    return reply.send({
      providers: list,
      cached: false,
      checkedAt: new Date().toISOString(),
    });
  });
}