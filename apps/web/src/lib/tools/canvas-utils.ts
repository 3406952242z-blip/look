/**
 * 画布层面的公用件。
 *
 * 为什么要有这个文件：所有"每像素循环"的操作都在主线程跑，2000px 的图
 * 一张就是 400 万次迭代，滑杆一拖界面就假死（实测四方连续卡 4.3 秒，
 * 换背景 5.4 秒）。能用 drawImage / createPattern / 合成模式解决的，
 * 一律交给浏览器自己算，比自己写循环快两个数量级。
 */

/** 重跑一次就多一个 blob URL；不回收会一直涨，预览图尤其明显 */
export function replaceUrl(
  prev: string | null,
  next: Blob | null,
): string | null {
  if (prev) URL.revokeObjectURL(prev);
  return next ? URL.createObjectURL(next) : null;
}

/** 按最长边等比缩一张画布出来（预览用，不动原件） */
export function scaleCanvas(
  src: HTMLCanvasElement,
  maxSide: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (scale === 1) return src;
  const out = document.createElement("canvas");
  out.width = Math.round(src.width * scale);
  out.height = Math.round(src.height * scale);
  const ctx = out.getContext("2d");
  if (!ctx) return src;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

/** 把图片画进一张 canvas（可限最长边） */
export function imageToCanvas(
  img: HTMLImageElement,
  maxSide?: number,
): HTMLCanvasElement {
  const scale = maxSide
    ? Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/**
 * 镜像平铺成 2×2 —— 用 drawImage 的负缩放做翻转，不碰像素数组。
 * 与 seamless.ts 里的 mirrorTile() 等价（那个留给单测，这个给界面用）。
 */
export function mirrorTileCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const out = document.createElement("canvas");
  out.width = w * 2;
  out.height = h * 2;
  const ctx = out.getContext("2d");
  if (!ctx) return src;
  ctx.drawImage(src, 0, 0);
  ctx.save();
  ctx.translate(w * 2, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(0, h * 2);
  ctx.scale(1, -1);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(w * 2, h * 2);
  ctx.scale(-1, -1);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  return out;
}

/**
 * 用 pattern 平铺预览 —— 一张 fillRect 就够了，不用逐像素。
 */
export function repeatTileCanvas(
  src: HTMLCanvasElement,
  times: number,
): HTMLCanvasElement {
  const n = Math.max(1, Math.min(8, Math.round(times)));
  const out = document.createElement("canvas");
  out.width = src.width * n;
  out.height = src.height * n;
  const ctx = out.getContext("2d");
  if (!ctx) return src;
  const pattern = ctx.createPattern(src, "repeat");
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  return out;
}

/** 统一的下载出口 */
export function downloadCanvas(
  canvas: HTMLCanvasElement,
  filename: string,
  type = "image/png",
) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    // 给浏览器一帧再回收，否则部分浏览器会把还没写完的 blob 干掉
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, type);
}

/**
 * 复制一份像素数据。
 * 每像素操作一定要在线程里跑，但"重新缩小原图 + 重新 getImageData"没必要次次做：
 * 把原图缓存住，只复制一份数据（3.8MB 内存拷贝 ~2ms）再改。
 */
export function cloneImageData(src: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
}

/** 在数据层做阈值去白底，返回非透明外接框（调用方自己 putImageData） */
export function cutoutBoxOnData(data: ImageData, threshold: number) {
  const px = data.data;
  const w = data.width;
  const h = data.height;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let removed = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const at = (y * w + x) * 4;
      const r = px[at] ?? 0;
      const g = px[at + 1] ?? 0;
      const b = px[at + 2] ?? 0;
      const a = px[at + 3] ?? 0;
      if (
        Math.min(r, g, b) >= threshold &&
        Math.max(r, g, b) - Math.min(r, g, b) < 12
      ) {
        px[at + 3] = 0;
        removed += 1;
      } else if (a > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  // removedRatio 给界面用：一张背景不是白色的照片，阈值法抠不掉任何东西，
  // 结果看起来像「没生效」。工具得自己说出来，而不是让用户以为坏了。
  const removedRatio = removed / Math.max(1, w * h);
  if (maxX < 0)
    return { x: 0, y: 0, width: w, height: h, removedRatio: 1 };
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    removedRatio,
  };
}

/** 阈值去近白底：就地改 alpha，返回非透明外接框 */
export function removeNearWhite(canvas: HTMLCanvasElement, threshold: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { x: 0, y: 0, width: canvas.width, height: canvas.height };
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  let minX = canvas.width;
  let minY = canvas.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const at = (y * canvas.width + x) * 4;
      const r = px[at] ?? 0;
      const g = px[at + 1] ?? 0;
      const b = px[at + 2] ?? 0;
      if (
        Math.min(r, g, b) >= threshold &&
        Math.max(r, g, b) - Math.min(r, g, b) < 12
      ) {
        px[at + 3] = 0;
      } else if (px[at + 3] ?? 0 > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  ctx.putImageData(data, 0, 0);
  if (maxX < 0)
    return { x: 0, y: 0, width: canvas.width, height: canvas.height };
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
