/**
 * 把图上的字"擦"掉，留下一张能垫在文字层下面的干净底图。
 *
 * 为什么需要它：OCR 出来的文字层是真的可编辑，但原图里那一行字还印在上面 ——
 * 用户改个字，底下那张图纹丝不动，就成了两套内容。所以提取文字的同时把字擦掉，
 * 底图 + 文字层才是同一份内容。
 *
 * 只做「近纯色底」的擦除：从每行 bbox 上下左右的邻域采中位色，整块填平。
 * 底越花越会露痕，这种情况如实标记为 rough，交给用户判断要不要用。
 */
import sharp from "sharp";

export type EraseBox = { x0: number; y0: number; x1: number; y1: number };

export type EraseResult = {
  png: Buffer;
  /** clean = 底色均匀，痕迹看不出来；rough = 底色花，擦完可能明显 */
  quality: "clean" | "rough";
  /** 邻域颜色的标准差均值，越小越均匀 */
  spread: number;
  erased: number;
};

const PAD = 2;
const RING = 8;

export async function eraseTextRegions(
  bytes: Buffer,
  boxes: EraseBox[],
): Promise<EraseResult> {
  const image = sharp(bytes).ensureAlpha();
  const { data, info } = await image
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width ?? 0;
  const height = info.height ?? 0;
  const channels = info.channels ?? 4;
  if (width === 0 || height === 0) {
    throw new Error("unreadable_image");
  }
  const pixel = (x: number, y: number): [number, number, number] => {
    const cx = Math.min(width - 1, Math.max(0, Math.round(x)));
    const cy = Math.min(height - 1, Math.max(0, Math.round(y)));
    const offset = (cy * width + cx) * channels;
    return [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0];
  };

  let spreadSum = 0;
  let sampled = 0;
  let erased = 0;

  for (const box of boxes) {
    const x0 = Math.max(0, Math.floor(box.x0) - PAD);
    const y0 = Math.max(0, Math.floor(box.y0) - PAD);
    const x1 = Math.min(width - 1, Math.ceil(box.x1) + PAD);
    const y1 = Math.min(height - 1, Math.ceil(box.y1) + PAD);
    if (x1 <= x0 || y1 <= y0) continue;

    // 采 bbox 外面一圈（RING 像素）的颜色 —— 那里一定没有字
    const ring: Array<[number, number, number]> = [];
    for (let x = x0; x <= x1; x += 2) {
      for (let d = 1; d <= RING; d += 1) {
        ring.push(pixel(x, y0 - d));
        ring.push(pixel(x, y1 + d));
      }
    }
    for (let y = y0; y <= y1; y += 2) {
      for (let d = 1; d <= RING; d += 1) {
        ring.push(pixel(x0 - d, y));
        ring.push(pixel(x1 + d, y));
      }
    }
    if (ring.length === 0) continue;

    const channelMedian = (channel: 0 | 1 | 2): number => {
      const values = ring.map((color) => color[channel]).sort((a, b) => a - b);
      const middle = Math.floor(values.length / 2);
      return values[middle] ?? 0;
    };
    const median: [number, number, number] = [
      channelMedian(0),
      channelMedian(1),
      channelMedian(2),
    ];
    const spread =
      ring.reduce((sum, color) => {
        const diff =
          (Math.abs(color[0] - median[0]) +
            Math.abs(color[1] - median[1]) +
            Math.abs(color[2] - median[2])) /
          3;
        return sum + diff;
      }, 0) / ring.length;
    spreadSum += spread;
    sampled += 1;

    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const offset = (y * width + x) * channels;
        data[offset] = median[0];
        data[offset + 1] = median[1];
        data[offset + 2] = median[2];
        if (channels > 3) data[offset + 3] = 255;
      }
    }
    erased += 1;
  }

  const png = await sharp(data, {
    raw: { width, height, channels },
  })
    .png()
    .toBuffer();

  const spread = sampled > 0 ? spreadSum / sampled : 0;
  return {
    png,
    quality: spread <= 6 ? "clean" : "rough",
    spread: Math.round(spread * 10) / 10,
    erased,
  };
}

/** 语言包预热：第一次用中文识别要下 20MB 左右，别让用户点按钮才开始下 */
export const OCR_LANGS = ["eng", "chi_sim", "chi_sim+eng"] as const;
export type OcrLang = (typeof OCR_LANGS)[number];
export function isOcrLang(value: string): value is OcrLang {
  return (OCR_LANGS as readonly string[]).includes(value);
}
export type { EraseBox as EraseRegion };
