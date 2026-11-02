/**
 * 颜色工具：换色的数学部分。
 *
 * 为什么不用 AI 换色：AI 会在换色时顺手改掉质感、褶皱、光照，客户要的是
 * "同一件东西换个颜色"，不是"重新画一遍"。像素级 HSL 替换的结果可控、
 * 可撤销、零成本，这才是设计交付要的东西。
 */

export type RGB = { r: number; g: number; b: number };
export type HSL = { h: number; s: number; l: number };

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const raw = m[1] ?? "";
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const to = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** h: 0–360, s/l: 0–1 */
export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const seg = Math.floor(hue / 60) % 6;
  const table: Array<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r1, g1, b1] = table[seg] ?? [0, 0, 0];
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/** 色相在圆环上，差值要走最短弧 */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

export type RecolorOptions = {
  /** 源色（点取的那一处） */
  from: RGB;
  /** 目标色 */
  to: RGB;
  /** 色相容差，单位度。0 = 只换完全相同的色相 */
  hueTolerance: number;
  /** 明度容差，0–1 */
  lightTolerance: number;
  /** 是否保留原图的明暗层次（推荐开） */
  keepLightness: boolean;
  /** 是否保留原图饱和度（推荐开） */
  keepSaturation: boolean;
};

/**
 * 就地替换像素。返回值是改了颜色的像素个数，方便界面提示
 * "本次替换了 xx% 的像素"，避免用户以为没生效。
 */
export function recolorPixels(
  data: Uint8ClampedArray,
  options: RecolorOptions,
): number {
  const from = rgbToHsl(options.from);
  const to = rgbToHsl(options.to);
  let changed = 0;

  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] ?? 255;
    if (alpha === 0) continue;

    const px = rgbToHsl({
      r: data[i] ?? 0,
      g: data[i + 1] ?? 0,
      b: data[i + 2] ?? 0,
    });

    // 灰阶像素没有有意义的色相，直接跳过（否则会把黑边一起染色）
    if (px.s < 0.08) continue;

    const dh = hueDistance(px.h, from.h);
    const dl = Math.abs(px.l - from.l);
    if (dh > options.hueTolerance || dl > options.lightTolerance) continue;

    // 离源色越近，替换越彻底；边缘像素做渐变，避免锯齿
    const dhRatio =
      options.hueTolerance === 0 ? 1 : 1 - dh / options.hueTolerance;
    const dlRatio =
      options.lightTolerance === 0 ? 1 : 1 - dl / options.lightTolerance;
    const weight = Math.min(1, Math.max(0, dhRatio * dlRatio)) ** 0.5;

    const next = hslToRgb({
      h: to.h,
      s: options.keepSaturation ? px.s : to.s,
      l: options.keepLightness ? px.l : to.l,
    });

    data[i] = Math.round((data[i] ?? 0) + (next.r - (data[i] ?? 0)) * weight);
    data[i + 1] = Math.round(
      (data[i + 1] ?? 0) + (next.g - (data[i + 1] ?? 0)) * weight,
    );
    data[i + 2] = Math.round(
      (data[i + 2] ?? 0) + (next.b - (data[i + 2] ?? 0)) * weight,
    );
    changed += 1;
  }

  return changed;
}
