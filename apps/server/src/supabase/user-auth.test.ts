import { describe, expect, it } from "vitest";

import { resolveVerificationKey } from "./user.js";

/**
 * 回归测试：锁住「用错密钥类型验签」这个曾经把用户踢出登录的 bug。
 *
 * 事故：Supabase 项目迁到非对称签名后，token 是 ES256 + kid，
 * 服务端却仍用 SUPABASE_JWT_SECRET（HS256）本地验签 → 验签失败 → 每个请求 401
 * → 前端收到 401 立刻 signOut → 用户看到「刚登进去就被踢出来」。
 */
const SECRET = new TextEncoder().encode(
  "legacy-hs256-secret-value-32bytes-long",
);

function b64(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** 只需要 header 正确：本地验签在 decode 阶段就决定用哪把钥匙，签名真假不在这一步 */
function mint(alg: "HS256" | "ES256", kid?: string): string {
  const header = { alg, typ: "JWT", ...(kid ? { kid } : {}) };
  const payload = {
    sub: "user-1",
    email: "test@loomic.dev",
    aud: "authenticated",
  };
  return `${b64(header)}.${b64(payload)}.fake-signature`;
}

describe("resolveVerificationKey", () => {
  it("HS256 token 用配置里的 secret 验（老项目仍然能用）", async () => {
    const token = await mint("HS256");
    const key = await resolveVerificationKey(
      token,
      { supabaseUrl: "https://example.supabase.co" },
      SECRET,
    );
    expect(key).toBe(SECRET);
  });

  it("ES256 token 不会拿 HS256 secret 去硬撞（这正是被踢出登录的原因）", async () => {
    const token = await mint("ES256", "some-kid");
    // supabaseUrl 为空 = 取不到 JWKS，此时必须返回 null 让调用方走远端校验，
    // 绝不能退回 secret
    const key = await resolveVerificationKey(
      token,
      { supabaseUrl: "" },
      SECRET,
    );
    expect(key).toBeNull();
  });

  it("token 解不开（不是 JWT）时返回 null，而不是抛异常", async () => {
    const key = await resolveVerificationKey(
      "not-a-jwt",
      { supabaseUrl: "https://example.supabase.co" },
      SECRET,
    );
    expect(key).toBeNull();
  });
});
