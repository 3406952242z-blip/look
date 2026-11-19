import { describe, expect, it } from "vitest";

import {
  buildAuth,
  buildUrl,
  type CustomEndpointConfig,
} from "../src/generation/custom-endpoint.js";

function cfg(over: Partial<CustomEndpointConfig>): CustomEndpointConfig {
  return {
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-test",
    authStyle: "bearer",
    authHeader: "Authorization",
    protocol: "openai",
    extraHeaders: {},
    extraBody: {},
    ...over,
  };
}

describe("buildAuth", () => {
  it("bearer 加 Bearer 前缀", () => {
    const { headers } = buildAuth(cfg({ apiKey: "sk-abc", authStyle: "bearer" }));
    expect(headers.Authorization).toBe("Bearer sk-abc");
  });

  it("token 用 Token 前缀（Replicate 就是这么认的）", () => {
    const { headers } = buildAuth(cfg({ apiKey: "r8_xyz", authStyle: "token" }));
    expect(headers.Authorization).toBe("Token r8_xyz");
  });

  it("key-pair 把 id:secret 拼成 Key id:secret", () => {
    const { headers } = buildAuth(
      cfg({ apiKey: "abc123:def456", authStyle: "key-pair" }),
    );
    expect(headers.Authorization).toBe("Key abc123:def456");
  });

  it("key-pair 只给一个值时退化成 Key id", () => {
    const { headers } = buildAuth(cfg({ apiKey: "abc123", authStyle: "key-pair" }));
    expect(headers.Authorization).toBe("Key abc123");
  });

  it("header 风格把 key 放进自定义头，不加任何前缀", () => {
    const { headers } = buildAuth(
      cfg({ apiKey: "k1", authStyle: "header", authHeader: "X-Api-Key" }),
    );
    expect(headers["X-Api-Key"]).toBe("k1");
    expect(headers.Authorization).toBeUndefined();
  });

  it("query 风格走 URL 参数，不进请求头", () => {
    const { headers, query } = buildAuth(
      cfg({ apiKey: "k2", authStyle: "query", authHeader: "api_key" }),
    );
    expect(query.api_key).toBe("k2");
    expect(headers.Authorization).toBeUndefined();
  });

  it("extraHeaders 原样带上（有些站要 X-Title 之类）", () => {
    const { headers } = buildAuth(
      cfg({ extraHeaders: { "X-Title": "Look", "HTTP-Referer": "https://x.dev" } }),
    );
    expect(headers["X-Title"]).toBe("Look");
    expect(headers["HTTP-Referer"]).toBe("https://x.dev");
  });
});

describe("buildUrl", () => {
  it("baseUrl 结尾的斜杠不叠加", () => {
    expect(buildUrl("https://a.com/v1/", "/images/generations", {})).toBe(
      "https://a.com/v1/images/generations",
    );
  });

  it("path 不带前导斜杠也能拼对", () => {
    expect(buildUrl("https://a.com/v1", "images/generations", {})).toBe(
      "https://a.com/v1/images/generations",
    );
  });

  it("path 为空时直接用 baseUrl", () => {
    expect(buildUrl("https://a.com/generate", "", {})).toBe(
      "https://a.com/generate",
    );
  });

  it("query 参数正确编码进 URL", () => {
    const url = buildUrl("https://a.com/v1", "/images/generations", {
      api_key: "k/2",
    });
    expect(url).toContain("api_key=k%2F2");
  });
});