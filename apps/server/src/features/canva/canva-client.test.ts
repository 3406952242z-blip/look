import { describe, expect, it } from "vitest";

import { CanvaError, importDesign, listDesigns } from "./canva-client.js";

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
