/**
 * 自定义端点执行器 —— 让用户填进来的任何服务商都能跑。
 *
 * 为什么需要这一层：注册表里的 provider 是「我方事先接好的 9 家」，模型名写死在
 * 代码里。用户想用别的家（Higgsfield / Replicate / 某个第三方网关 / 自建服务），
 * 光有 base_url + key 不够——四家的鉴权头长得完全不一样：
 *
 *   OpenAI 系      Authorization: Bearer sk-xxx
 *   Replicate      Authorization: Token r8_xxx
 *   Higgsfield     Authorization: Key <id>:<secret>
 *   自建/小众      X-Api-Key: xxx  或  ?api_key=xxx 放 URL 上
 *
 * 只认 Bearer 的「自定义模型」框填后三种一律 401，那就不是「支持所有模型」。
 * 这里把鉴权方式和调用协议都做成配置项，模型名不做任何白名单校验。
 */

import { GenerationError } from "./utils.js";

export type AuthStyle = "bearer" | "token" | "key-pair" | "header" | "query";
export type EndpointProtocol = "openai" | "openai-chat" | "replicate" | "raw";

export interface CustomEndpointConfig {
  baseUrl: string;
  apiKey: string;
  authStyle: AuthStyle;
  authHeader: string;
  protocol: EndpointProtocol;
  extraHeaders: Record<string, string>;
  extraBody: Record<string, unknown>;
}

/** apiKey 里带冒号时按 `<id>:<secret>` 拆开，供 key-pair 风格使用。 */
function splitKeyPair(apiKey: string): [string, string] {
  const idx = apiKey.indexOf(":");
  if (idx === -1) return [apiKey, ""];
  return [apiKey.slice(0, idx), apiKey.slice(idx + 1)];
}

/**
 * 按 authStyle 造请求头 / 查询串。
 * 返回的是「已经能直接塞进 fetch」的东西：headers 里不含 query 参数，
 * 需要放 URL 的单独返回，调用方自己拼。
 */
export function buildAuth(cfg: CustomEndpointConfig): {
  headers: Record<string, string>;
  query: Record<string, string>;
} {
  const headers: Record<string, string> = { ...cfg.extraHeaders };
  const query: Record<string, string> = {};

  switch (cfg.authStyle) {
    case "bearer":
      headers[cfg.authHeader || "Authorization"] = `Bearer ${cfg.apiKey}`;
      break;
    case "token":
      // Replicate 的写法，前缀是 Token 不是 Bearer
      headers[cfg.authHeader || "Authorization"] = `Token ${cfg.apiKey}`;
      break;
    case "key-pair": {
      // Higgsfield：`Key <id>:<secret>`；只给了一个值就当 id，secret 留空
      const [id, secret] = splitKeyPair(cfg.apiKey);
      headers[cfg.authHeader || "Authorization"] = secret
        ? `Key ${id}:${secret}`
        : `Key ${id}`;
      break;
    }
    case "header":
      headers[cfg.authHeader || "X-Api-Key"] = cfg.apiKey;
      break;
    case "query":
      query[cfg.authHeader || "api_key"] = cfg.apiKey;
      break;
  }
  return { headers, query };
}

/** 拼出最终 URL：baseUrl 已经带 / 就不重复加，query 里只放鉴权。 */
export function buildUrl(
  baseUrl: string,
  path: string,
  query: Record<string, string>,
): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  const joined = path ? `${trimmed}${path.startsWith("/") ? "" : "/"}${path}` : trimmed;
  const url = new URL(joined);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.toString();
}

/** 上游返回非 2xx 时把 body 前 400 字带出来，否则用户只看得到「失败了」。 */
export async function readUpstreamError(
  res: Response,
  provider: string,
): Promise<GenerationError> {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 400);
  } catch {
    // 读不出来就算了，状态码本身还有信息
  }
  return new GenerationError(
    provider,
    res.status === 401 || res.status === 403 ? "invalid_key" : "upstream_error",
    `HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
  );
}

/** 轮询到终态。Replicate 这类异步协议统一用它。 */
export async function pollUntilDone(options: {
  url: string;
  headers: Record<string, string>;
  provider: string;
  /** 从每次轮询的 body 里取 { done, failed, output } */
  interpret: (body: unknown) => {
    done: boolean;
    failed?: string;
    output?: unknown;
  };
  intervalMs?: number;
  timeoutMs?: number;
}): Promise<unknown> {
  const interval = options.intervalMs ?? 2500;
  const deadline = Date.now() + (options.timeoutMs ?? 600_000);

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));
    const res = await fetch(options.url, { headers: options.headers });
    if (!res.ok) throw await readUpstreamError(res, options.provider);

    const body = (await res.json()) as unknown;
    const state = options.interpret(body);
    if (state.failed) {
      throw new GenerationError(
        options.provider,
        "generation_failed",
        String(state.failed).slice(0, 400),
      );
    }
    if (state.done) return state.output;
  }
  throw new GenerationError(
    options.provider,
    "timeout",
    "上游一直没给结果，超时放弃",
  );
}