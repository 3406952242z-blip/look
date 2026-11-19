import { afterEach, describe, expect, it, vi } from "vitest";

import { prepareFilesForExport } from "../src/lib/canvas-export-files";

/**
 * 这段逻辑存在的唯一理由是：画布上的图是网关签名 URL 不是 data:，
 * 原样交给 exportToBlob 会卡在读图且没有任何报错。所以三个行为都得钉住：
 * 已经是 data: 的原样过、签名 URL 的必须转、转不动的必须跳过而不是拖着整次导出。
 */
const api = (files: Record<string, unknown>) => ({
  getFiles: () => files,
});

describe("prepareFilesForExport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("已经是 data URL 的素材原样保留，不发请求", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);

    const file = { id: "a", dataURL: "data:image/png;base64,AAAA", mimeType: "image/png" };
    const { files, skipped } = await prepareFilesForExport(
      api({ a: file }),
    );

    expect(files.a).toBe(file);
    expect(spy).not.toHaveBeenCalled();
    expect(skipped).toBe(0);
  });

  it("签名 URL 的素材被抓成真正的 data URL", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        blob: async () => new Blob([bytes], { type: "image/png" }),
      }),
    );

    const { files, skipped } = await prepareFilesForExport(
      api({
        b: { dataURL: "http://127.0.0.1:54321/storage/v1/object/sign/x.png", mimeType: "image/png" },
      }),
    );

    const out = files.b as { dataURL: string; mimeType: string };
    expect(out.dataURL.startsWith("data:")).toBe(true);
    expect(out.mimeType).toBe("image/png");
    expect(skipped).toBe(0);
  });

  it("读不出来的素材被跳过，不拖累其它素材", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down")),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { files, skipped } = await prepareFilesForExport(
      api({
        bad: { dataURL: "http://example.com/x.png" },
        good: { dataURL: "data:image/png;base64,BBBB" },
      }),
    );

    expect(files.bad).toBeUndefined();
    expect(files.good).toBeDefined();
    expect(skipped).toBe(1);
  });

  it("getFiles 返回空也不算错", async () => {
    const { files, skipped } = await prepareFilesForExport({ getFiles: () => ({}) });
    expect(Object.keys(files)).toHaveLength(0);
    expect(skipped).toBe(0);
  });
});