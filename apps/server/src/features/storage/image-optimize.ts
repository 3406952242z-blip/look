import sharp from "sharp";

/**
 * 上传前压缩生成的图片。
 *
 * 生图默认吐 PNG，单张常在 1–3MB；同一张压成 WebP 通常只剩三成，
 * 而 Supabase 免费额度只有 1GB，历史上一批测试图就把桶塞爆了。
 *
 * 保守策略：
 * - 小于 400KB 不动（省不了多少，还多一次解码）
 * - 有 alpha 的用无损 WebP（保住透明，仍比 PNG 小）
 * - 压完反而变大就放弃，返回原图
 * - 任何异常都退回原图，绝不让压缩失败挡住出图
 */
const MIN_BYTES_TO_OPTIMIZE = 400 * 1024;
const LOSSY_QUALITY = 86;
const ALPHA_QUALITY = 90;

export type OptimizedImage = {
  buffer: Buffer;
  contentType: string;
  ext: "webp" | "png";
  savedBytes: number;
};

export async function optimizeImageForStorage(
  buffer: Buffer,
  mimeType: string,
): Promise<OptimizedImage> {
  const baseline = (): OptimizedImage => ({
    buffer,
    contentType: mimeType,
    ext: mimeType === "image/webp" ? "webp" : "png",
    savedBytes: 0,
  });

  if (buffer.length < MIN_BYTES_TO_OPTIMIZE) return baseline();
  if (!mimeType.startsWith("image/")) return baseline();
  // GIF 动图/动画 WebP 转码会丢帧，直接放过
  if (mimeType === "image/gif") return baseline();

  try {
    const image = sharp(buffer, { animated: false });
    const meta = await image.metadata();
    const hasAlpha = Boolean(meta.hasAlpha);
    const encoded = await image
      .webp(
        hasAlpha
          ? { lossless: true, effort: 4 }
          : { quality: LOSSY_QUALITY, alphaQuality: ALPHA_QUALITY, effort: 4 },
      )
      .toBuffer();

    if (encoded.length >= buffer.length) return baseline();

    return {
      buffer: encoded,
      contentType: "image/webp",
      ext: "webp",
      savedBytes: buffer.length - encoded.length,
    };
  } catch {
    return baseline();
  }
}