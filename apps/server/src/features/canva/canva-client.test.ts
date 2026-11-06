import { describe, expect, it } from "vitest";

import {
  CanvaError,
  importDesign,
  listDesigns,
  refreshToken,
} from "./canva-client.js";

/** 记录请求的假 fetch：先返回建作业，再返回成功 */
function fakeFetcher(routes: Record<string, unknown>[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let index = 0;
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const body = routes[Math.min(index, routes.length - 1)];
    index += 1;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe("importDesign", () => {
  it("body 是裸字节，Import-Metadata 里的标题是 base64（中文不能直接进 header）", async () => {
    const { fetcher, calls } = fakeFetcher([
      { job: { id: "job-1", status: "in_progress" } },
      {
        job: {
          status: "success",
          result: {
            design: { id: "DAF123", url: "https://canva.com/d/DAF123" },
          },
        },
      },
    ]);
    const result = await importDesign(
      "token-abc",
      {
        bytes: Buffer.from("8BPS-fake"),
        mimeType: "image/vnd.adobe.photoshop",
        title: "品牌海报 分层稿",
      },
      { timeoutMs: 5_000 },
      fetcher,
    );

    expect(result).toEqual({
      designId: "DAF123",
      url: "https://canva.com/d/DAF123",
    });

    const create = calls[0]!;
    expect(create.url).toBe("https://api.canva.com/rest/v1/imports");
    expect(
      (create.init?.headers as Record<string, string>)["content-type"],
    ).toBe("application/octet-stream");
    const metadata = JSON.parse(
      (create.init?.headers as Record<string, string>)["import-metadata"]!,
    ) as { title_base64: string; mime_type: string };
    expect(metadata.mime_type).toBe("image/vnd.adobe.photoshop");
    // 解回来必须是原文，不能被 header 的 ASCII 限制吃掉
    expect(Buffer.from(metadata.title_base64, "base64").toString("utf8")).toBe(
      "品牌海报 分层稿",
    );
  });

  it("作业失败要抛错，而不是返回一个空 designId", async () => {
    const { fetcher } = fakeFetcher([
      { job: { id: "job-2" } },
      { job: { status: "failed", error: { message: "unsupported file" } } },
    ]);
    await expect(
      importDesign(
        "t",
        {
          bytes: Buffer.from("x"),
          mimeType: "image/vnd.adobe.photoshop",
          title: "t",
        },
        { timeoutMs: 3_000 },
        fetcher,
      ),
    ).rejects.toBeInstanceOf(CanvaError);
  });
});

describe("listDesigns", () => {
  it("401 归成 token_expired，调用方才知道该刷新", async () => {
    const fetcher = (async () =>
      new Response("nope", { status: 401 })) as unknown as typeof fetch;
    await expect(listDesigns("bad", {}, fetcher)).rejects.toMatchObject({
      code: "token_expired",
    });
  });
});

describe("refreshToken", () => {
  it("没配 client_id/secret 时明确报 not_connected，且一个请求都不发", async () => {
    const previousId = process.env.CANVA_CLIENT_ID;
    const previousSecret = process.env.CANVA_CLIENT_SECRET;
    delete process.env.CANVA_CLIENT_ID;
    delete process.env.CANVA_CLIENT_SECRET;
    try {
      const { fetcher, calls } = fakeFetcher([{ access_token: "x" }]);
      await expect(refreshToken("refresh-1", fetcher)).rejects.toMatchObject({
        code: "not_connected",
      });
      expect(calls).toHaveLength(0);
    } finally {
      if (previousId !== undefined) process.env.CANVA_CLIENT_ID = previousId;
      if (previousSecret !== undefined)
        process.env.CANVA_CLIENT_SECRET = previousSecret;
    }
  });

  it("配了 client 就用 Basic 认证换新 token；没回新 refresh_token 时沿用旧的", async () => {
    const previousId = process.env.CANVA_CLIENT_ID;
    const previousSecret = process.env.CANVA_CLIENT_SECRET;
    process.env.CANVA_CLIENT_ID = "cid";
    process.env.CANVA_CLIENT_SECRET = "csecret";
    try {
      const { fetcher, calls } = fakeFetcher([
        { access_token: "new-access", expires_in: 3600 },
      ]);
      const token = await refreshToken("refresh-1", fetcher);
      expect(token.accessToken).toBe("new-access");
      // Canva 有时不回新 refresh_token；此时必须沿用旧的，否则下次刷新就断了
      expect(token.refreshToken).toBe("refresh-1");

      const [call] = calls;
      expect(call?.url).toContain("/oauth/token");
      const headers = new Headers(
        (call?.init?.headers ?? {}) as Record<string, string>,
      );
      expect(headers.get("authorization")).toBe(
        `Basic ${Buffer.from("cid:csecret").toString("base64")}`,
      );
      expect(String(call?.init?.body)).toContain("grant_type=refresh_token");
    } finally {
      if (previousId === undefined) delete process.env.CANVA_CLIENT_ID;
      else process.env.CANVA_CLIENT_ID = previousId;
      if (previousSecret === undefined) delete process.env.CANVA_CLIENT_SECRET;
      else process.env.CANVA_CLIENT_SECRET = previousSecret;
    }
  });
});
