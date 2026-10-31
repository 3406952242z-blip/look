import { type Options, convertBuffer } from "@visioncortex/vtracer";

/**
 * 位图 → 矢量。
 *
 * 只对「logo / 字标 / 图标」这类有明确色块和清晰边缘的图有意义。
 * 照片转出来是一堆色块马赛克：所有引擎都一样，这不是调参能救的，
 * 所以产品上只给窄入口，并且文案里不许叫「矢量化」，叫「描摹」。
 */

export type TraceOptions = {
  /** 限定颜色数：logo 一般 3-8 色，给 12 已经够宽容 */
  maxColors?: number | undefined;
  /** 纯黑白字标：二值化比色彩聚类干净得多 */
  binary?: boolean | undefined;
};

export function clampColors(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 12;
  return Math.min(32, Math.max(2, Math.round(n)));
}

export function traceOptionsFor(options: TraceOptions): Options {
  if (options.binary) {
    return {
      clustering: "bw",
      mode: "spline",
      filterSpeckle: 4,
      cornerThreshold: 60,
      lengthThreshold: 4,
      simplify: 1,
      pathPrecision: 2,
    };
  }
  return {
    clustering: "color-cluster",
    hierarchical: "stacked",
    mode: "spline",
    filterSpeckle: 4,
    colorPrecision: 6,
    // 差异越大，层越少、越干净：logo 要的是"少而准"，不是"还原每个渐变"
    layerDifference: 16,
    cornerThreshold: 60,
    lengthThreshold: 4,
    simplify: 1.5,
    maxColors: clampColors(options.maxColors),
    optimize: 1,
    pathPrecision: 2,
  } as Options;
}

export type TraceResult = {
  svg: string;
  bytes: number;
  colors: number;
  paths: number;
};

/** 数一数结果里用了多少种填充色（报告用，不参与生成） */
export function countFills(svg: string): number {
  const fills = new Set<string>();
  for (const match of svg.matchAll(/fill="(#[0-9a-fA-F]{3,8})"/g)) {
    fills.add(match[1]!.toLowerCase());
  }
  return fills.size;
}

export function countPaths(svg: string): number {
  return (svg.match(/<path/g) ?? []).length;
}

export function traceImage(
  bytes: Buffer,
  mimeType: string | undefined,
  options: TraceOptions = {},
): TraceResult {
  const png =
    /\.png$/i.test(mimeType ?? "") || (bytes[0] === 0x89 && bytes[1] === 0x50);
  // vtracer 只吃 PNG/JPEG/GIF/BMP 原始字节；dataURL 里的 base64 已经解在这了
  if (!png && !(bytes[0] === 0xff && bytes[1] === 0xd8)) {
    throw new Error("unsupported_image");
  }
  const svg = convertBuffer(bytes, traceOptionsFor(options));
  return {
    svg,
    bytes: Buffer.byteLength(svg, "utf8"),
    colors: countFills(svg),
    paths: countPaths(svg),
  };
}
