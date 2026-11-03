/**
 * 花接口的限流。
 *
 * 为什么要它：生成类接口是唯一「一次点击就真花钱」的入口。之前全仓只有兑换码
 * 做了限流，生成链路完全没有——脚本刷、前端死循环重试、面板被随便调用，
 * 都会直接把上游账单刷起来。额度系统能拦住余额不足，但拦不住「有余额时被刷光」。
 *
 * 只做内存计数：单进程部署够用，多实例要换成 Redis/DB。窗口滑动的算法与
 * credits.ts 里的兑换码限流保持一致，避免两套语义。
 */

export interface RateLimitRule {
  /** 窗口长度 */
  windowMs: number;
  /** 窗口内允许的次数 */
  max: number;
  /** 超限时给用户看的话 */
  message: string;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** 还要等多久（毫秒），用于 Retry-After */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitDecision;
  /** 测试用：清空计数 */
  reset(): void;
}

export function createRateLimiter(rule: RateLimitRule): RateLimiter {
  const hits = new Map<string, number[]>();

  // 防止 Map 无限增长：每次 check 顺手清掉一个过期的键（O(1) 摊还）
  let sweepCursor = 0;

  function sweep(now: number) {
    const keys = Array.from(hits.keys());
    if (keys.length === 0) return;
    for (let i = 0; i < 3 && keys.length > 0; i++) {
      const key = keys[(sweepCursor + i) % keys.length];
      if (!key) continue;
      const list = hits.get(key);
      if (!list) continue;
      const alive = list.filter((t) => now - t < rule.windowMs);
      if (alive.length === 0) hits.delete(key);
      else hits.set(key, alive);
    }
    sweepCursor = (sweepCursor + 3) % Math.max(keys.length, 1);
  }

  return {
    check(key: string): RateLimitDecision {
      const now = Date.now();
      if (hits.size > 5000) sweep(now);

      const list = (hits.get(key) ?? []).filter((t) => now - t < rule.windowMs);

      if (list.length >= rule.max) {
        const oldest = list[0] ?? now;
        hits.set(key, list);
        return {
          allowed: false,
          retryAfterMs: Math.max(0, rule.windowMs - (now - oldest)),
        };
      }

      list.push(now);
      hits.set(key, list);
      return { allowed: true, retryAfterMs: 0 };
    },
    reset() {
      hits.clear();
      sweepCursor = 0;
    },
  };
}

/** 生成类接口：10 分钟 60 次。正常人一天也用不到这个量级。 */
export const GENERATION_RATE_LIMIT: RateLimitRule = {
  windowMs: 10 * 60 * 1000,
  max: 60,
  message: "生成请求太频繁了，等几分钟再来。",
};

/** 这些路径会真的花钱，必须限流。前缀匹配。 */
export const COSTLY_ROUTE_PREFIXES = [
  "/api/agent/generate-image",
  "/api/agent/generate-video",
  "/api/agent/runs",
  "/api/design-research",
  "/api/commissions/", // /:id/run 等，前缀够用
] as const;

export function isCostlyRoute(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return COSTLY_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * 限流 key：优先用 token（同一用户在多个 IP 也共享额度），
 * 没有 token 就退回 IP（未登录也该被限，否则可以拿 401 刷日志）。
 */
export function rateLimitKey(
  headers: Record<string, unknown>,
  ip: string,
): string {
  const auth = headers.authorization;
  if (typeof auth === "string" && auth.length > 16) {
    return `t:${auth.slice(-24)}`;
  }
  return `ip:${ip}`;
}
