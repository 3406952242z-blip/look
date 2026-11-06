import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import type { FastifyRequest } from "fastify";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";

import type { Database } from "@loomic/shared";

import type { ServerEnv } from "../config/env.js";
import { proxyAwareFetch } from "./proxy-fetch.js";

export type UserSupabaseClient = SupabaseClient<Database>;

export type AuthenticatedUser = {
  accessToken: string;
  email: string;
  id: string;
  userMetadata: Record<string, unknown>;
};

export type RequestAuthenticator = {
  authenticate(
    request: Pick<FastifyRequest, "headers">,
  ): Promise<AuthenticatedUser | null>;
};

// --- In-memory auth cache (keyed by token, TTL 5 min) ---

const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;

type CachedAuth = { user: AuthenticatedUser; expiresAt: number };
const authCache = new Map<string, CachedAuth>();

function getCachedAuth(token: string): AuthenticatedUser | null {
  const entry = authCache.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authCache.delete(token);
    return null;
  }
  return entry.user;
}

function setCachedAuth(token: string, user: AuthenticatedUser): void {
  authCache.set(token, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });

  // Lazy eviction: remove expired entries when cache grows large
  if (authCache.size > 500) {
    const now = Date.now();
    for (const [key, val] of authCache) {
      if (now > val.expiresAt) authCache.delete(key);
    }
  }
}

// --- Authenticator factory ---

// Parse JWK JSON string into a CryptoKey at startup (async init)
let jwtPublicKeyPromise: Promise<
  Awaited<ReturnType<typeof importJWK>> | Uint8Array
> | null = null;

function initJwtKey(
  env: Pick<ServerEnv, "supabaseJwtSecret">,
): Promise<Awaited<ReturnType<typeof importJWK>> | Uint8Array> | null {
  if (!env.supabaseJwtSecret) return null;

  try {
    const jwk = JSON.parse(env.supabaseJwtSecret);
    return importJWK(jwk, jwk.alg ?? "ES256");
  } catch {
    // Not a JWK JSON — treat as HMAC symmetric secret
    return Promise.resolve(new TextEncoder().encode(env.supabaseJwtSecret));
  }
}

type VerificationKey = Awaited<ReturnType<typeof importJWK>> | Uint8Array;

// --- JWKS：非对称签名密钥 ---
//
// Supabase 新项目用 ES256 + kid 签 JWT。旧的 SUPABASE_JWT_SECRET（HS256）验不了
// ES256 的 token —— 表现就是「登录成功但立刻被踢」：前端拿到 401 → signOut → 回登录页。
// 这里按 token header 的 kid 去 JWKS 取公钥，缓存 1 小时；不认识的 kid 立刻重取一次
// （应对密钥轮换），别把用户锁在门外。
const jwksCache = new Map<string, VerificationKey>();
let jwksFetchedAt = 0;
const JWKS_TTL_MS = 60 * 60 * 1000;

async function fetchJwks(supabaseUrl: string): Promise<void> {
  const fetcher = proxyAwareFetch() ?? fetch;
  const response = await fetcher(
    `${supabaseUrl}/auth/v1/.well-known/jwks.json`,
  );
  if (!response.ok) throw new Error(`jwks fetch failed: ${response.status}`);
  const body = (await response.json()) as {
    keys?: Array<Record<string, unknown>>;
  };
  const next = new Map<string, VerificationKey>();
  for (const jwk of body.keys ?? []) {
    const kid = jwk.kid;
    if (typeof kid !== "string") continue;
    const alg = typeof jwk.alg === "string" ? jwk.alg : "ES256";
    next.set(
      kid,
      await importJWK(jwk as unknown as Parameters<typeof importJWK>[0], alg),
    );
  }
  jwksCache.clear();
  for (const [kid, key] of next) jwksCache.set(kid, key);
  jwksFetchedAt = Date.now();
}

export async function resolveVerificationKey(
  token: string,
  env: Pick<ServerEnv, "supabaseUrl">,
  legacyKey: VerificationKey | null,
): Promise<VerificationKey | null> {
  let header: { alg?: string; kid?: string };
  try {
    header = decodeProtectedHeader(token);
  } catch {
    return null;
  }

  // 对称签名（老项目）才用 secret；ES256/RS256 走 JWKS
  if ((header.alg ?? "") === "HS256" && legacyKey) return legacyKey;

  const kid = typeof header.kid === "string" ? header.kid : undefined;
  const fresh = Date.now() - jwksFetchedAt < JWKS_TTL_MS;
  if (kid && fresh) {
    const cached = jwksCache.get(kid);
    if (cached) return cached;
  }
  if (!env.supabaseUrl) return null;

  try {
    await fetchJwks(env.supabaseUrl);
  } catch {
    return kid ? (jwksCache.get(kid) ?? null) : null;
  }
  return kid ? (jwksCache.get(kid) ?? null) : null;
}

export function createSupabaseRequestAuthenticator(
  env: Pick<ServerEnv, "supabaseAnonKey" | "supabaseJwtSecret" | "supabaseUrl">,
): RequestAuthenticator {
  jwtPublicKeyPromise = initJwtKey(env);

  // 本地验签优先；验不了（例如新项目的 ES256 没有对应 kid）再退回远端 getUser()
  const createUserClient = createUserSupabaseClientFactory(env);

  return {
    async authenticate(request) {
      const accessToken = readBearerToken(request.headers.authorization);
      if (!accessToken) return null;

      // 1. Check cache first
      const cached = getCachedAuth(accessToken);
      if (cached) return cached;

      // 2. Local JWT verification (preferred) —— 按 token 的 alg/kid 选密钥
      const legacyKey = jwtPublicKeyPromise ? await jwtPublicKeyPromise : null;
      const verificationKey = await resolveVerificationKey(
        accessToken,
        env,
        legacyKey,
      );
      if (verificationKey) {
        try {
          const { payload } = await jwtVerify(accessToken, verificationKey, {
            audience: "authenticated",
          });

          const userId = payload.sub;
          const email =
            typeof payload.email === "string" ? payload.email : null;

          if (!userId || !email) return null;

          const user: AuthenticatedUser = {
            accessToken,
            email,
            id: userId,
            userMetadata: isRecord(payload.user_metadata)
              ? (payload.user_metadata as Record<string, unknown>)
              : {},
          };

          setCachedAuth(accessToken, user);
          return user;
        } catch {
          // Invalid / expired token
          return null;
        }
      }

      // 3. Fallback: remote auth.getUser()
      if (createUserClient) {
        const client = createUserClient(accessToken);
        const { data, error } = await client.auth.getUser();

        if (error || !data.user || !data.user.email) return null;

        const user: AuthenticatedUser = {
          accessToken,
          email: data.user.email,
          id: data.user.id,
          userMetadata: isRecord(data.user.user_metadata)
            ? data.user.user_metadata
            : {},
        };

        setCachedAuth(accessToken, user);
        return user;
      }

      return null;
    },
  };
}

export function createUserSupabaseClientFactory(
  env: Pick<ServerEnv, "supabaseAnonKey" | "supabaseUrl">,
) {
  return (accessToken: string): UserSupabaseClient => {
    if (!env.supabaseUrl || !env.supabaseAnonKey) {
      throw new Error(
        "SUPABASE_URL and SUPABASE_ANON_KEY are required for user-scoped Supabase access.",
      );
    }

    const proxiedFetch = proxyAwareFetch();
    return createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        // 配了代理才接管 fetch（见 proxy-fetch.ts：Node 22.12 的内置 fetch 不读 HTTPS_PROXY）
        ...(proxiedFetch ? { fetch: proxiedFetch } : {}),
      },
    });
  };
}

function readBearerToken(
  authorizationHeader: string | string[] | undefined,
): string | null {
  if (typeof authorizationHeader !== "string") {
    return null;
  }

  const [scheme, token] = authorizationHeader.trim().split(/\s+/, 2);

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
