import { PNG } from "pngjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hydrateCanvasFiles } from "./hydrate-files.js";

function tinyPng(): Buffer {
  const png = new PNG({ width: 4, height: 4 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 200;
    png.data[i + 1] = 40;
    png.data[i + 2] = 60;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("hydrateCanvasFiles", () => {
  it("storage-first 画布的 storageUrl 会被抓成 base64，图片层才不会丢", async () => {
    const bytes = tinyPng();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(Uint8Array.from(bytes), { status: 200 })),
    );

    const files = await hydrateCanvasFiles({
      f1: {
        storageUrl:
          "http://127.0.0.1:54321/storage/v1/object/project-assets/a/b.png?token=local",
        mimeType: "image/png",
      },
    });

    expect(files.f1?.dataURL?.startsWith("data:image/png;base64,")).toBe(true);
    expect(files.f1?.storageUrl).toBe(
      "http://127.0.0.1:54321/storage/v1/object/project-assets/a/b.png?token=local",
    );
  });

  it("已经内联的 data: 不再走网络", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const dataURL = "data:image/png;base64,AAAA";
    const files = await hydrateCanvasFiles({ f1: { dataURL } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(files.f1?.dataURL).toBe(dataURL);
  });

  it("oss:// 标记（没有 storageUrl）保持原样，交给上游计入 missingImages", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const files = await hydrateCanvasFiles({
      f1: { dataURL: "oss://project-assets/a/b.png" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(files.f1?.dataURL).toBe("oss://project-assets/a/b.png");
  });

  it("抓取失败不影响其余文件", async () => {
    const bytes = tinyPng();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("bad")
          ? new Response(null, { status: 403 })
          : new Response(Uint8Array.from(bytes), { status: 200 }),
      ),
    );
    const files = await hydrateCanvasFiles({
      bad: { storageUrl: "http://127.0.0.1:54321/storage/v1/object/x/bad.png" },
      ok: { storageUrl: "http://127.0.0.1:54321/storage/v1/object/x/ok.png" },
    });
    expect(files.bad?.dataURL).toBeUndefined();
    expect(files.ok?.dataURL?.startsWith("data:")).toBe(true);
  });
});