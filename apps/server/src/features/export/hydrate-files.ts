import type { CanvasFileRecord } from "./psd-export.js";

/**
 * 把存储引用换成可解码的 base64。
 *
 * 画布采用 storage-first：`files[id].dataURL` 在保存时被替换成 `oss://bucket/path` 标记，
 * 加载时再签成 `storageUrl`。而 PSD 导出只认 `data:` 前缀 —— 结果就是**图片层全部丢失**：
 * 导出的 PSD 里只剩背景和形状，接口却回 200，用户拿到手上才发现图没了。
 *
 * 这里在导出前把 storageUrl 抓回内存（签名 URL 是本机网关，一次几十毫秒）。
 * 抓不到的保持原样：上游会把它计入 missingImages，由响应头如实报给界面。
 */

const FETCH_TIMEOUT_MS = 20_000;

function mimeFromUrl(url: string, fallback: string | undefined): string {
  const match = /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.exec(url);
  if (match?.[1]) {
    const ext = match[1].toLowerCase();
    return `image/${ext === "jpg" ? "jpeg" : ext}`;
  }
  return fallback ?? "image/png";
}

export async function hydrateCanvasFiles(
  files: CanvasFileRecord | undefined,
): Promise<CanvasFileRecord> {
  if (!files) return {};
  const ids = Object.keys(files);
  if (ids.length === 0) return {};

  const entries = await Promise.all(
    ids.map(async (id): Promise<[string, CanvasFileRecord[string]]> => {
      const file = files[id];
      if (!file) return [id, {}];
      if (file.dataURL?.startsWith("data:")) return [id, file];

      const url =
        file.storageUrl ??
        (file.dataURL?.startsWith("http") ? file.dataURL : undefined);
      if (!url) return [id, file];

      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) return [id, file];
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length === 0) return [id, file];
        return [
          id,
          {
            ...file,
            dataURL: `data:${mimeFromUrl(url, file.mimeType)};base64,${buffer.toString("base64")}`,
          },
        ];
      } catch {
        return [id, file];
      }
    }),
  );

  return Object.fromEntries(entries);
}