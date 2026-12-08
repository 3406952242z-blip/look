/**
 * 供应商目录 —— 部署里「有哪些可用的 key 位」的唯一事实来源。
 *
 * 为什么要单独一份：可用模型列表原来只按订阅档位算 accessible（人人 true），
 * 设置页的「接口体检」又只hardcode了千问 / OpenAI / Gemini 三家。结果就是
 * 第三方网关 key 过期了，界面还把那 12 个模型标成可用，用户点下去生成失败 ——
 * 看起来像产品坏了，其实是 key 死了。
 *
 * 这里把每个供应商的 key 位、base 位、探测方式集中声明，health 和
 * image-models 两个路由都从这里读，新增供应商只改这一个文件。
 *
 * 约定：keyEnvs 里任意一个存在就算「配了」；probe 为空的供应商说明它的鉴权
 * 不是一条 GET 能验的（OAuth / 签名），状态如实报「已配置未验证」，不假装健康。
 */

export type ProviderState =
  | "ok"
  | "invalid_key"
  | "not_configured"
  | "unverified"
  | "unreachable";

export interface ProviderSpec {
  /** 模型列表里的 provider 字段（provider.name） */
  id: string;
  label: string;
  /** 任一个存在即视为配置了 */
  keyEnvs: string[];
  baseEnvs?: string[];
  defaultBase?: string;
  /** 探测路径；空 = 不做在线探测 */
  probePath?: string;
  /** key 放 query 而不是 header（Google 风格） */
  keyInQuery?: boolean;
  /** 一句「这个 key 去哪拿」，界面上直接摆出来 */
  hint: string;
}

export const PROVIDER_SPECS: readonly ProviderSpec[] = [
  {
    id: "qwen",
    label: "千问 / DashScope（阿里云百炼）",
    keyEnvs: ["QWEN_IMAGE_API_KEY", "DASHSCOPE_API_KEY"],
    baseEnvs: ["QWEN_IMAGE_BASE_URL", "DASHSCOPE_API_BASE"],
    probePath: "/models",
    hint: "阿里云百炼控制台 → API-KEY 管理，拿 sk- 开头的 key",
  },
  {
    id: "openai",
    label: "OpenAI 兼容（官方 / 第三方网关）",
    keyEnvs: ["OPENAI_API_KEY"],
    baseEnvs: ["OPENAI_API_BASE"],
    defaultBase: "https://api.openai.com/v1",
    probePath: "/models",
    hint: "填 base_url + key 即可，只要兼容 OpenAI 协议就能用",
  },
  {
    id: "google",
    label: "Gemini / Google AI Studio",
    keyEnvs: ["GOOGLE_API_KEY", "GEMINI_IMAGE_API_KEY"],
    baseEnvs: ["GEMINI_IMAGE_API_BASE"],
    defaultBase: "https://generativelanguage.googleapis.com/v1beta",
    probePath: "/models",
    keyInQuery: true,
    hint: "aistudio.google.com → Get API key",
  },
  {
    id: "volces",
    label: "火山方舟（豆包视觉）",
    keyEnvs: ["VOLCES_API_KEY"],
    baseEnvs: ["VOLCES_BASE_URL"],
    defaultBase: "https://ark.cn-beijing.volces.com/api/v3",
    probePath: "/models",
    hint: "火山引擎方舟控制台 → API Key 管理",
  },
  {
    id: "replicate",
    label: "Replicate",
    keyEnvs: ["REPLICATE_API_TOKEN"],
    probePath: "/v1/account",
    defaultBase: "https://api.replicate.com",
    hint: "replicate.com/account/api-tokens",
  },
  {
    id: "google-vertex",
    label: "Google Vertex AI（GCP 项目）",
    keyEnvs: ["GOOGLE_VERTEX_PROJECT"],
    hint: "需要 GCP 项目号 + 服务账号；不是填 key 而是给凭据文件",
  },
  {
    id: "metaso",
    label: "Metaso（视频）",
    keyEnvs: ["METASO_API_KEY"],
    baseEnvs: ["METASO_API_BASE"],
    hint: "Metaso 平台控制台",
  },
];

const PROBE_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 10 * 60 * 1000;

function envValue(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

/** 这个供应商在当前环境里配没配 key；没配时把缺的变量名带回去，界面能直接指路。 */
export function providerConfigState(spec: ProviderSpec): {
  configured: boolean;
  key: string | null;
  base: string;
  missing: string[];
} {
  const key = envValue(...spec.keyEnvs);
  const base =
    (spec.baseEnvs ? envValue(...spec.baseEnvs) : null) ??
    spec.defaultBase ??
    "";
  return {
    configured: Boolean(key),
    key,
    base,
    missing: key ? [] : [...spec.keyEnvs],
  };
}

export function specForProvider(providerId: string): ProviderSpec | undefined {
  return PROVIDER_SPECS.find((spec) => spec.id === providerId);
}

export interface ProviderHealth {
  id: string;
  label: string;
  state: ProviderState;
  detail: string;
  hint: string;
  checkedAt: string;
}

/** 一个供应商可能要试多个探测地址（第三方网关 / DashScope 原生端点 / 官方端点口径都不同）。 */
function buildProbePlan(spec: ProviderSpec, base: string): string[] {
  const trimmed = base.replace(/\/+$/, "");
  const urls: string[] = [];
  const isGoogleHost = /googleapis\.com$/i.test(new URL(trimmed).hostname);

  if (spec.id === "qwen") {
    // 千问的 base 可能是「compatible-mode 前缀」也可能是 multimodal 生成端点；
    // 探测统一走 compatible-mode，那是唯一会老实返回模型列表的路径。
    try {
      const origin = new URL(trimmed).origin;
      urls.push(`${origin}/compatible-mode/v1/models`);
      urls.push(`${origin}/v1/models`);
    } catch {
      // base 不是合法 URL 就交给下面兜底
    }
  }
  urls.push(`${trimmed}/models`);
  return isGoogleHost ? urls.map((u) => `${u}?key=`) : urls;
}

function authHeadersFor(url: string, key: string): Record<string, string> {
  // Google 官方端点只认 ?key=，第三方网关一律 Bearer
  if (url.endsWith("?key=")) {
    return { accept: "application/json" };
  }
  return { authorization: `Bearer ${key}`, accept: "application/json" };
}

async function probe(
  spec: ProviderSpec,
  key: string,
  base: string,
): Promise<{ state: ProviderState; detail: string }> {
  if (!spec.probePath) {
    return { state: "unverified", detail: "已配置（这个供应商的鉴权没法用一条 GET 验证）" };
  }
  if (!base) {
    return { state: "unverified", detail: "已配置（但没填接口地址）" };
  }

  let plan: string[];
  try {
    plan = buildProbePlan(spec, base);
  } catch {
    return { state: "unverified", detail: "接口地址不是合法 URL" };
  }

  let inconclusive = 0;
  for (const template of plan) {
    const url = template.endsWith("?key=")
      ? `${template}${encodeURIComponent(key)}`
      : template;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers: authHeadersFor(template, key),
        signal: controller.signal,
      });
      if (response.ok) return { state: "ok", detail: `HTTP ${response.status}` };
      if (response.status === 401 || response.status === 403) {
        return { state: "invalid_key", detail: `key 被拒（HTTP ${response.status}）` };
      }
      // 400/404/405/422 = 这个地址不吃探测请求，换个地址再试，别急着说人家挂了
      inconclusive += 1;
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
  return {
    state: "unverified",
    detail:
      inconclusive > 1
        ? "已配置（接口地址不支持探测，只能实跑验证）"
        : "已配置（探测请求被拒，但没判 key 无效）",
  };
}

let cache: { at: number; list: ProviderHealth[] } | null = null;

/** 打一遍所有已配置的供应商；force=false 时走 10 分钟内存缓存。 */
export async function getProviderHealth(force = false): Promise<{
  list: ProviderHealth[];
  cached: boolean;
  checkedAt: string;
}> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return {
      list: cache.list,
      cached: true,
      checkedAt: new Date(cache.at).toISOString(),
    };
  }
  const checkedAt = new Date().toISOString();
  const list = await Promise.all(
    PROVIDER_SPECS.map(async (spec): Promise<ProviderHealth> => {
      const config = providerConfigState(spec);
      if (!config.configured) {
        return {
          id: spec.id,
          label: spec.label,
          state: "not_configured",
          detail: `没配 ${config.missing.join(" / ")}`,
          hint: spec.hint,
          checkedAt,
        };
      }
      const result = await probe(spec, config.key as string, config.base);
      return { id: spec.id, label: spec.label, ...result, hint: spec.hint, checkedAt };
    }),
  );
  cache = { at: Date.now(), list };
  return { list, cached: false, checkedAt };
}

/** 只读缓存，不触发网络 —— 给模型列表这种不能等的地方用。 */
export function peekProviderHealth(): Map<string, ProviderHealth> {
  const map = new Map<string, ProviderHealth>();
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    for (const item of cache.list) map.set(item.id, item);
  }
  return map;
}
