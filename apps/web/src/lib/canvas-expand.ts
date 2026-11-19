/**
 * 扩图（outpaint）的几何层。
 *
 * 为什么不能只靠提示词：生成模型改不了画幅。你让 gpt-image「把这张图扩成 16:9」，
 * 它要么原样还回来，要么按 16:9 重新编一张内容全变的新图——不是「原图两侧长出背景」。
 * 真正能确定的是几何：先把画布按目标比例撑开，原图按原位贴进去，空白区交给
 * AI 去填。所以这里只算数字，不碰图像本身，好让结果可复现。
 */

export interface ExpandGeometry {
  /** 新画布尺寸（像素） */
  canvasWidth: number;
  canvasHeight: number;
  /** 原图在新画布中的左上角坐标，居中 */
  offsetX: number;
  offsetY: number;
  /** 原图在新画布中的显示尺寸（扩图不缩放原图，通常等于原尺寸） */
  drawWidth: number;
  drawHeight: number;
}

/** "16:9" → 16/9；容忍 "16x9" / "16 : 9" / 空白 */
export function parseRatio(ratio: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)\s*$/i.exec(ratio);
  if (!m) throw new Error(`无法识别的画幅比例: ${ratio}`);
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!w || !h) throw new Error(`画幅比例含 0: ${ratio}`);
  return w / h;
}

/**
 * 算出「把 width×height 的图放进 targetRatio 画布」的几何。
 *
 * 三个约束：
 *   1. 原图像素不缩（缩放会掉清晰度，用户要的是「旁边长出来」）
 *   2. 原图居中
 *   3. 新画布尽量贴近原图面积，不为了凑整数比例把画布撑得很大
 */
export function computeExpandGeometry(input: {
  width: number;
  height: number;
  targetRatio: string;
  /** 扩完最长边不超过这个值，防止 4K 图扩完变 8K 打爆内存 */
  maxEdge?: number;
}): ExpandGeometry {
  const { width, height, targetRatio } = input;
  if (width <= 0 || height <= 0) {
    throw new Error("原图尺寸无效");
  }
  const ratio = parseRatio(targetRatio);

  // 原图已经是对应比例（误差 0.5% 内）就没得扩，直接返回原尺寸
  const current = width / height;
  if (Math.abs(current - ratio) / ratio < 0.005) {
    return {
      canvasWidth: width,
      canvasHeight: height,
      offsetX: 0,
      offsetY: 0,
      drawWidth: width,
      drawHeight: height,
    };
  }

  let canvasWidth: number;
  let canvasHeight: number;
  if (current > ratio) {
    // 原图更宽 → 上下长出来，宽不动
    canvasWidth = width;
    canvasHeight = Math.round(width / ratio);
  } else {
    // 原图更高 → 左右长出来，高不动
    canvasHeight = height;
    canvasWidth = Math.round(height * ratio);
  }

  const maxEdge = input.maxEdge ?? 4096;
  const longest = Math.max(canvasWidth, canvasHeight);
  if (longest > maxEdge) {
    const scale = maxEdge / longest;
    canvasWidth = Math.round(canvasWidth * scale);
    canvasHeight = Math.round(canvasHeight * scale);
  }

  // 原图在新画布里的尺寸：只在被 maxEdge 压缩过时才跟着缩
  const drawScale = Math.min(canvasWidth / width, canvasHeight / height, 1);
  const drawWidth = Math.round(width * drawScale);
  const drawHeight = Math.round(height * drawScale);

  return {
    canvasWidth,
    canvasHeight,
    offsetX: Math.round((canvasWidth - drawWidth) / 2),
    offsetY: Math.round((canvasHeight - drawHeight) / 2),
    drawWidth,
    drawHeight,
  };
}

/** 扩出去的区域占总面积的比例，用来说明「AI 要补多少」 */
export function expandedAreaRatio(geo: ExpandGeometry): number {
  const total = geo.canvasWidth * geo.canvasHeight;
  const original = geo.drawWidth * geo.drawHeight;
  return total > 0 ? 1 - original / total : 0;
}

export interface ExpandRenderResult {
  /** 扩好画布的 data URL（原图居中，扩出去的部分是纯白） */
  dataUrl: string;
  geometry: ExpandGeometry;
}

/**
 * 把图片按目标比例扩画布。原图像素原样贴进去，新增区域填白。
 *
 * 白底而不是透明：下游要交给生成模型去填，透明区在多数编辑模型里会被当成
 * 「删除这里」而不是「这里缺东西」，反而糊掉。
 */
export async function renderExpandedImage(
  source: string,
  targetRatio: string,
  options?: { maxEdge?: number; fill?: string },
): Promise<ExpandRenderResult> {
  const img = await loadImage(source);
  const geometry = computeExpandGeometry({
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    targetRatio,
    ...(options?.maxEdge ? { maxEdge: options.maxEdge } : {}),
  });

  const canvas = document.createElement("canvas");
  canvas.width = geometry.canvasWidth;
  canvas.height = geometry.canvasHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 canvas 2d");

  ctx.fillStyle = options?.fill ?? "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    img,
    geometry.offsetX,
    geometry.offsetY,
    geometry.drawWidth,
    geometry.drawHeight,
  );

  return { dataUrl: canvas.toDataURL("image/png"), geometry };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // 跨域图不带这个属性会污染 canvas，toDataURL 直接抛 SecurityError
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}