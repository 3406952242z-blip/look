/**
 * 四方连续（无缝图案）。
 *
 * 用镜像拼贴而不是"偏移 + 边缘羽化"：镜像的数学性质保证上下、左右接缝
 * 完全一致，重复平铺时看不到断线；羽化法在低对比度图案上还是会露白边。
 *
 * 代价是图案带对称性。对包装、印花、水印底纹这类用途，对称不是缺点 ——
 * 它比"接缝错位"安全得多。
 */

export type TileSource = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

function readPixel(
  src: TileSource,
  x: number,
  y: number,
  out: Uint8ClampedArray,
  at: number,
) {
  const cw = src.width;
  const ch = src.height;
  // 镜像读：越界就反射回去
  const mx = x < 0 ? -x - 1 : x >= cw ? 2 * cw - x - 1 : x;
  const my = y < 0 ? -y - 1 : y >= ch ? 2 * ch - y - 1 : y;
  const idx =
    (Math.min(ch - 1, Math.max(0, my)) * cw +
      Math.min(cw - 1, Math.max(0, mx))) *
    4;
  out[at] = src.data[idx] ?? 0;
  out[at + 1] = src.data[idx + 1] ?? 0;
  out[at + 2] = src.data[idx + 2] ?? 0;
  out[at + 3] = src.data[idx + 3] ?? 255;
}

/**
 * 生成 2×2 镜像平铺。
 *
 * 布局：
 *   [ 原图 ][ 左右镜像 ]
 *   [ 上下镜像 ][ 中心对称 ]
 * 这样整块再横向、纵向重复时，边界处的像素天然相等。
 */
export function mirrorTile(src: TileSource): TileSource {
  const w = src.width;
  const h = src.height;
  const outW = w * 2;
  const outH = h * 2;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      const at = (y * outW + x) * 4;
      const sx = x < w ? x : 2 * w - x - 1;
      const sy = y < h ? y : 2 * h - y - 1;
      const idx = (sy * w + sx) * 4;
      out[at] = src.data[idx] ?? 0;
      out[at + 1] = src.data[idx + 1] ?? 0;
      out[at + 2] = src.data[idx + 2] ?? 0;
      out[at + 3] = src.data[idx + 3] ?? 255;
    }
  }

  return { width: outW, height: outH, data: out };
}

/**
 * 平铺 n×n 用于预览。只用于界面展示，不用于下载（下载给单块）。
 */
export function repeatTile(src: TileSource, times: number): TileSource {
  const n = Math.max(1, Math.min(8, Math.round(times)));
  const outW = src.width * n;
  const outH = src.height * n;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      const sx = x % src.width;
      const sy = y % src.height;
      const at = (y * outW + x) * 4;
      const idx = (sy * src.width + sx) * 4;
      out[at] = src.data[idx] ?? 0;
      out[at + 1] = src.data[idx + 1] ?? 0;
      out[at + 2] = src.data[idx + 2] ?? 0;
      out[at + 3] = src.data[idx + 3] ?? 255;
    }
  }

  return { width: outW, height: outH, data: out };
}
