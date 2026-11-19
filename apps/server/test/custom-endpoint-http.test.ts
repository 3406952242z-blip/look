import { createServer, type IncomingMessage, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { generateWithCustomEndpoint } from "../src/generation/custom-image.js";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

interface Captured {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

const servers: Server[] = [];

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

/** 起一个会记录请求的假上游，返回 { baseUrl, captured } */
async function startFakeUpstream(
  respond: () => unknown,
): Promise<{ baseUrl: string; captured: Captured[] }> {
  const captured: Captured[] = [];
  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    captured.push({
      method: req.method ?? "",
      path: req.url ?? "",
      headers: req.headers,
      body,
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(respond()));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as { port: number }).port;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, captured };
}

afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

describe("自定义端点：真实 HTTP 链路", () => {
  it("Bearer + openai：打到 /images/generations，模型名原样透传", async () => {
    const { baseUrl, captured } = await startFakeUpstream(() => ({
      data: [{ b64_json: PNG_1PX }],
    }));

    await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "sk-abc123",
        authStyle: "bearer",
        authHeader: "Authorization",
        protocol: "openai",
        extraHeaders: {},
        extraBody: {},
      },
      { prompt: "hello", model: "not-in-any-registry-v9", aspectRatio: "1:1" },
    );

    const req = captured[0]!;
    expect(req.path).toBe("/v1/images/generations");
    expect(req.headers.authorization).toBe("Bearer sk-abc123");
    const body = JSON.parse(req.body) as { model: string; prompt: string; size: string };
    // 「支持所有模型」的兑现点：不校验白名单
    expect(body.model).toBe("not-in-any-registry-v9");
    expect(body.prompt).toBe("hello");
    expect(body.size).toBe("1024x1024");
  });

  it("Token 鉴权用 Token 前缀，不是 Bearer（Replicate 就这么认）", async () => {
    const { baseUrl, captured } = await startFakeUpstream(() => ({
      data: [{ b64_json: PNG_1PX }],
    }));

    await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "r8_secret",
        authStyle: "token",
        authHeader: "Authorization",
        protocol: "openai",
        extraHeaders: {},
        extraBody: {},
      },
      { prompt: "x", model: "m" },
    );

    expect(captured[0]!.headers.authorization).toBe("Token r8_secret");
  });

  it("query 鉴权把 key 放 URL，不放请求头", async () => {
    const { baseUrl, captured } = await startFakeUpstream(() => ({
      data: [{ b64_json: PNG_1PX }],
    }));

    await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "qk-1",
        authStyle: "query",
        authHeader: "api_key",
        protocol: "openai",
        extraHeaders: {},
        extraBody: {},
      },
      { prompt: "x", model: "m" },
    );

    expect(captured[0]!.path).toContain("api_key=qk-1");
    expect(captured[0]!.headers.authorization).toBeUndefined();
  });

  it("OpenAI 官方的 b64_json 返回能被解析（这是最容易漏的形状）", async () => {
    const { baseUrl } = await startFakeUpstream(() => ({
      created: 1,
      data: [{ b64_json: PNG_1PX }],
    }));

    const result = await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "sk-x",
        authStyle: "bearer",
        authHeader: "Authorization",
        protocol: "openai",
        extraHeaders: {},
        extraBody: {},
      },
      { prompt: "x", model: "gpt-image-like" },
    );

    expect(result.url.startsWith("data:image/png;base64,")).toBe(true);
    expect(result.url.length).toBeGreaterThan(PNG_1PX.length);
  });

  it("openai-chat 协议从 choices 里挖图，并带上 extraHeaders", async () => {
    const { baseUrl, captured } = await startFakeUpstream(() => ({
      choices: [
        {
          message: {
            content: [
              { type: "image_url", image_url: { url: `data:image/png;base64,${PNG_1PX}` } },
            ],
          },
        },
      ],
    }));

    const result = await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "k",
        authStyle: "bearer",
        authHeader: "Authorization",
        protocol: "openai-chat",
        extraHeaders: { "X-Title": "Look" },
        extraBody: {},
      },
      { prompt: "draw a cat", model: "chat-model" },
    );

    expect(captured[0]!.path).toBe("/v1/chat/completions");
    expect(captured[0]!.headers["x-title"]).toBe("Look");
    expect(result.url.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("extraBody 合并进请求体（各家私有参数靠它兜底）", async () => {
    const { baseUrl, captured } = await startFakeUpstream(() => ({
      data: [{ b64_json: PNG_1PX }],
    }));

    await generateWithCustomEndpoint(
      {
        baseUrl,
        apiKey: "k",
        authStyle: "bearer",
        authHeader: "Authorization",
        protocol: "openai",
        extraHeaders: {},
        extraBody: { quality: "high" },
      },
      { prompt: "y", model: "m" },
    );

    expect((JSON.parse(captured[0]!.body) as { quality: string }).quality).toBe("high");
  });

  it("上游报错时把状态码和 body 带出来，别只说「失败了」", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "INVALID_API_KEY" }));
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as { port: number }).port;

    await expect(
      generateWithCustomEndpoint(
        {
          baseUrl: `http://127.0.0.1:${port}/v1`,
          apiKey: "bad",
          authStyle: "bearer",
          authHeader: "Authorization",
          protocol: "openai",
          extraHeaders: {},
          extraBody: {},
        },
        { prompt: "x", model: "m" },
      ),
    ).rejects.toThrow(/401.*INVALID_API_KEY/s);
  });
});