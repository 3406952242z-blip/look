import { ProxyAgent, fetch as undiciFetch } from "undici";

/**
 * 让服务端的 Supabase REST 调用走本机代理。
 *
 * 为什么需要：Node 22.12 的内置 fetch（undici）**不读** HTTPS_PROXY，而
 * `NODE_USE_ENV_PROXY=1` 在 22.12 上还没生效（22.21+ 才有）。于是同一台机器上
 * pg（5432）连得通、REST（443）直接 ECONNRESET —— 表现为分享页、版本接口
 * 对真实 token 也回 404。
 *
 * 只在 env 里显式配了代理时才接管；没配就返回 undefined，调用方保持默认行为
 * （部署机上通常直连，不该被这段代码影响）。
 */
function resolveProxyUrl(): string | undefined {
  const raw =
    process.env.HTTPS_PROXY ??
    process.env.https_proxy ??
    process.env.HTTP_PROXY ??
    process.env.http_proxy;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

let cachedFetch: typeof globalThis.fetch | undefined;

export function proxyAwareFetch(): typeof globalThis.fetch | undefined {
  const proxyUrl = resolveProxyUrl();
  if (!proxyUrl) return undefined;
  if (!cachedFetch) {
    const dispatcher = new ProxyAgent(proxyUrl);
    cachedFetch = ((input: unknown, init: unknown) =>
      // undici 的 fetch 与全局 fetch 签名一致，只是多一个 dispatcher
      undiciFetch(
        input as never,
        {
          ...((init as Record<string, unknown> | undefined) ?? {}),
          dispatcher,
        } as never,
      )) as unknown as typeof globalThis.fetch;
  }
  return cachedFetch;
}

/**
 * 传给 `createClient(url, key, {...proxyClientOptions()})`。
 * 没配代理时返回空对象，等于不改变现状。
 */
export function proxyClientOptions(): {
  global?: { fetch: typeof globalThis.fetch };
} {
  const proxyFetch = proxyAwareFetch();
  return proxyFetch ? { global: { fetch: proxyFetch } } : {};
}
