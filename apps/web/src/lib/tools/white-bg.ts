/**
 * 白底图：把抠好的透明图摆到纯白画布上，带留白比例与比例裁剪。
 *
 * 电商主图的规矩是"主体占画面 70–85%，四周留白均匀"，所以这里不是简单
 * 铺一层白，而是先量出主体的外接框，再按目标比例居中摆放。
 */

export type Fit = {
  /** 目标画布尺寸 */
  width: number;
  height: number;
  /** 主体在画布上的位置与尺寸 */
  x: number;
  y: number;
  drawW: number;
  drawH: number;
};

export type FitOptions = {
  /** 主体原始尺寸 */
  srcWidth: number;
  srcHeight: number;
  /** 目标宽高比，例如 1 表示 1:1，0.8 表示 4:5 */
  aspect: number;
  /** 四周留白占短边的比例，0.08 = 8% */
  padding: number;
  /** 输出短边像素 */
  size: number;
};

/** 纯函数部分：给定比例与留白，算出画布与摆放位置，便于单测 */
export function computeFit(options: FitOptions): Fit {
  const padding = Math.min(0.4, Math.max(0, options.padding));
  const size = Math.max(64, Math.round(options.size));
  const width = options.aspect >= 1 ? size : Math.round(size * options.aspect);
  const height = options.aspect >= 1 ? Math.round(size / options.aspect) : size;

  const innerW = width * (1 - padding * 2);
  const innerH = height * (1 - padding * 2);
  const scale = Math.min(innerW / options.srcWidth, innerH / options.srcHeight);
  const drawW = Math.max(1, Math.round(options.srcWidth * scale));
  const drawH = Math.max(1, Math.round(options.srcHeight * scale));

  return {
    width,
    height,
    x: Math.round((width - drawW) / 2),
    y: Math.round((height - drawH) / 2),
    drawW,
    drawH,
  };
}

/** 找出一张 RGBA 图的非透明外接框（去背结果的边缘常有 1px 半透明毛边） */
export function contentBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 0;
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) return { x: 0, y: 0, width, height };
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
