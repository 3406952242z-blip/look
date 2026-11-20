// 样机合成：把产品图按透视贴进真实照片的屏幕区域。
//
// 为什么不能用 drawImage 直接缩放到目标矩形：
//   名片、手持手机这类照片里屏幕是真正的透视四边形（四条边长度不等）。
//   仿射变换（scale/rotate/skew）只能表达平行四边形，硬贴的结果是「图没有跟着
//   倾斜」，一眼假。要贴对必须算单应矩阵（homography）。
//
// 为什么又要拆成三角形：
//   Canvas 2D 只有 setTransform（6 参数仿射），没有透视变换。行业做法是把目标
//   四边形细分网格，每小格用两个三角形做仿射 —— 格子越小越接近透视。
//   24×24 在 1000px 区域内肉眼已看不出接缝。
//
// 素材是远程的：安装包里只有模板坐标表，照片第一次用到时才下载并缓存。
// 加载失败要明确报错，不能静默返回一张空白图 —— 那看起来像功能坏了。

import {
  MOCKUP_ASSET_BASE,
  MOCKUP_ASSET_FALLBACK_BASE,
  MOCKUP_TEMPLATES,
  type MockupTemplate,
  type Point,
  findMockupTemplate,
  roundRect,
} from "./mockup-templates";

/** 单位正方形四角到目标四点的单应矩阵（3×3，末位固定 1，所以只存 8 个数） */
export type Homography = [number, number, number, number, number, number, number, number];

/**
 * 解单应矩阵：单位正方形 → quad。
 * 对应关系：u,v ∈ [0,1]，(0,0)→p0, (1,0)→p1, (1,1)→p2, (0,1)→p3
 */
export function homographyFromUnitSquare(quad: readonly Point[]): Homography {
  if (quad.length !== 4) throw new Error("quad 必须是 4 个点");
  const [p0, p1, p2, p3] = quad as [Point, Point, Point, Point];

  const src: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const dst: readonly Point[] = [p0, p1, p2, p3];
  const A: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const [u, v] = src[i]!;
    const { x, y } = dst[i]!;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }

  // 高斯消元（带部分主元，纯前缀除法在退化四点上会放大误差）
  for (let col = 0; col < 8; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 8; r += 1) {
      if (Math.abs(A[r]![col]!) > Math.abs(A[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(A[pivot]![col]!) < 1e-12) throw new Error("四点退化，无法求单应矩阵");
    [A[col], A[pivot]] = [A[pivot]!, A[col]!];
    const pv = A[col]![col]!;
    for (let c = col; c <= 8; c += 1) A[col]![c] = A[col]![c]! / pv;
    for (let r = 0; r < 8; r += 1) {
      if (r === col) continue;
      const f = A[r]![col]!;
      if (f === 0) continue;
      for (let c = col; c <= 8; c += 1) A[r]![c] = A[r]![c]! - f * A[col]![c]!;
    }
  }
  const h = A.map((row) => row[8]!);
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
}

/** 把 (u,v) 经单应矩阵映射到目标坐标 */
export function applyHomography(h: Homography, u: number, v: number): Point {
  const denom = h[6] * u + h[7] * v + 1;
  return {
    x: (h[0] * u + h[1] * v + h[2]) / denom,
    y: (h[3] * u + h[4] * v + h[5]) / denom,
  };
}

/**
 * 3×3 单应矩阵求逆（末位用 1 表示，返回同样 8 个数）。
 *
 * 贴图必须用逆矩阵：正向 h 把单位方形的 (u,v) 送到目标四边形，
 * 而逐像素渲染是反过来的 —— 对每个目标像素，我们要问「你对应源图的哪个
 * 位置」。方向搞反就是全黑或全错位，PIL 的 Image.PERSPECTIVE 也是这个约定。
 */
export function invertHomography(h: Homography): Homography {
  const [a, b, c, d, e, f, g, i] = h;
  // 完整 3×3：[[a,b,c],[d,e,f],[g,i,1]]
  const A = e * 1 - f * i;
  const B = -(d * 1 - f * g);
  const C = d * i - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error("单应矩阵退化，四点共线");
  const inv = [
    A / det, -(b * 1 - c * i) / det, (b * f - c * e) / det,
    B / det, (a * 1 - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * i - b * g) / det, (a * e - b * d) / det,
  ];
  // 归一化到末位 = 1
  const w = inv[8]!;
  return [
    inv[0]! / w, inv[1]! / w, inv[2]! / w,
    inv[3]! / w, inv[4]! / w, inv[5]! / w,
    inv[6]! / w, inv[7]! / w,
  ];
}


// ---------------------------------------------------------------- 素材加载与缓存

const CACHE_NAME = "look-mockup-v1";
const memoryCache = new Map<string, HTMLImageElement>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // GitHub Release / 对象存储都要带 CORS，否则 canvas 会被污染导不出 PNG
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          `样机素材加载失败：${url}\n可能是素材未上传、网络不通，或该地址不允许跨域。`,
        ),
      );
    img.src = url;
  });
}

function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return loadImage(url).finally(() => {
    // 图已经解码进 HTMLImageElement，objectURL 可以立刻释放
    setTimeout(() => URL.revokeObjectURL(url), 0);
  });
}

/**
 * 取模板素材图。顺序：内存 → Cache Storage → 网络。
 * Cache Storage 让「装完第一次联网、之后离线」成立；不可用时退化为纯内存。
 */
export async function loadTemplateImage(
  template: MockupTemplate,
): Promise<HTMLImageElement> {
  const hit = memoryCache.get(template.sourceUrl);
  if (hit) return hit;

  const hasCache = typeof caches !== "undefined";
  if (hasCache) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(template.sourceUrl);
      if (cached) {
        const img = await blobToImage(await cached.blob());
        memoryCache.set(template.sourceUrl, img);
        return img;
      }
    } catch {
      // 缓存读失败不该阻断下载，继续走网络
    }
  }

  // 主源失联就回落到备用源。两个都挂才报错 —— 之前这里只打了 Release 地址，
  // 而 Release 根本没发布过，四个模板全部 404，功能等于不存在。
  const urls = [template.sourceUrl];
  if (template.sourceUrl.startsWith(MOCKUP_ASSET_BASE)) {
    urls.push(
      template.sourceUrl.replace(MOCKUP_ASSET_BASE, MOCKUP_ASSET_FALLBACK_BASE),
    );
  }
  let res: Response | null = null;
  let lastErr = "";
  for (const url of urls) {
    try {
      const r = await fetch(url, { mode: "cors" });
      if (r.ok) {
        res = r;
        break;
      }
      lastErr = `HTTP ${r.status}`;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  if (!res) {
    throw new Error(`样机素材下载失败（${lastErr}）：${template.sourceUrl}`);
  }
  const blob = await res.blob();
  if (hasCache) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(template.sourceUrl, new Response(blob.slice(0)));
    } catch {
      // 存不进缓存也还能用，只是下次要重下
    }
  }
  const img = await blobToImage(blob);
  memoryCache.set(template.sourceUrl, img);
  return img;
}

/** 预下载全部素材，供「离线可用」这一步使用。失败的不阻断其他。 */
export async function prefetchTemplateImages(): Promise<{
  ok: string[];
  failed: { id: string; message: string }[];
}> {
  const ok: string[] = [];
  const failed: { id: string; message: string }[] = [];
  await Promise.all(
    MOCKUP_TEMPLATES.map(async (t) => {
      try {
        await loadTemplateImage(t);
        ok.push(t.id);
      } catch (err) {
        failed.push({ id: t.id, message: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
  return { ok, failed };
}

// ---------------------------------------------------------------- 合成

export interface RenderMockupOptions {
  /** 细分格数，越大越贴合真透视；24 在 1000px 区域肉眼无接缝 */
  grid?: number;
  /** 屏幕区域亮度补偿，覆盖模板里的 screenExposure */
  exposure?: number;
  /** 是否叠真实反光。默认开 —— 关掉就是一张哑光贴纸，别关。 */
  reflection?: boolean;
  /** 反光增量增益。1.0 = 原始高光，1.5 更亮。不是不透明度 */
  reflectionStrength?: number;
  /** 玻璃吸收造成的整体压暗，0.05–0.08 接近真实面板 */
  glassDim?: number;
  /** 边缘内阴影强度，0.3–0.5。这是「被边框咬住」的观感来源 */
  edgeShadow?: number;
  /** 内阴影宽度（像素），按窄边框取 5–10 */
  edgeWidth?: number;
  /** 角部暗角强度，0.2–0.3 */
  vignette?: number;
}

export interface RenderMockupResult {
  dataUrl: string;
  template: MockupTemplate;
  /** 实际使用的素材图（已解码），调用方要预览时不必再取 */
  backdrop: HTMLImageElement;
}

/**
 * 把产品图贴进模板的屏幕区域，返回合成后的 data URL。
 *
 * 注意：这是纯合成，不改变产品图的像素内容。想要「AI 补光 / 融入环境」是
 * 另一层，应该把这张合成图再交给编辑模型，而不是在这里假装做了。
 */
export async function renderMockup(
  product: HTMLImageElement | HTMLCanvasElement,
  templateId: string,
  options: RenderMockupOptions = {},
): Promise<RenderMockupResult> {
  const template = findMockupTemplate(templateId);
  if (!template) throw new Error(`没有这个样机模板: ${templateId}`);
  return renderMockupWithTemplate(product, template, options);
}

/**
 * 用运行时给定的模板渲染 —— 用户上传的实拍照片走这条路。
 *
 * 内置模板只有在 MOCKUP_TEMPLATES 里才能按 id 查到，而用户自己点的四角
 * 是运行时才有的。所以把「取素材」和「贴图」拆开：
 * renderMockup(按 id) → renderMockupWithTemplate(按对象)。
 */
export async function renderMockupWithTemplate(
  product: HTMLImageElement | HTMLCanvasElement,
  template: MockupTemplate,
  options: RenderMockupOptions = {},
): Promise<RenderMockupResult> {
  const backdrop = await loadTemplateImage(template);

  const canvas = document.createElement("canvas");
  canvas.width = template.width;
  canvas.height = template.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("拿不到 2d 上下文");

  // 1. 真实照片铺满画布
  ctx.drawImage(backdrop, 0, 0, template.width, template.height);

  // 2. 裁到屏幕区域（有圆角就裁圆角，否则贴图会盖住机身圆角显得廉价）
  ctx.save();
  clipScreenArea(ctx, template);

  // 3. 透视贴图。屏幕有圆角就先把源图抠成圆角，圆弧会跟着透视一起变形。
  const screenW =
    (template.screen[1].x -
      template.screen[0].x +
      (template.screen[2].x - template.screen[3].x)) /
    2;
  const src =
    template.screenRadius > 0
      ? roundCorners(product, template.screenRadius / screenW)
      : product;
  const h = homographyFromUnitSquare(template.screen);
  paintPerspective(ctx, src, h, template);

  // 4. 曝光对齐：屏幕本身在照片里有明暗，贴一张纯白图进去会「发光」。
  //    压一层半透明黑/白，让产品图落在同一个亮度层级上。
  const exposure = options.exposure ?? template.screenExposure;
  if (exposure !== 0) {
    ctx.fillStyle =
      exposure < 0
        ? `rgba(0,0,0,${Math.min(0.45, Math.abs(exposure) * 0.35)})`
        : `rgba(255,255,255,${Math.min(0.45, exposure * 0.35)})`;
    ctx.fillRect(0, 0, template.width, template.height);
  }

  // 5. 真实反光：只叠「底图屏幕区高于平均亮度的部分」。
  //    不能直接把底图 screen 上去 —— 白屏底图上 screen(白, x) = 白，
  //    设计图会被冲成一片白雾（实测对比度从 38 塌到 11，用户原话
  //    「颜色和本来的质感都没了」）。增量层基线为黑，只留高光。
  if (options.reflection !== false) {
    const inc = buildReflectionIncrement(
      backdrop,
      template,
      options.reflectionStrength ?? 1.2,
    );
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(inc, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }

  // 6. 屏幕光学。少了这一步，四角对得再准也是一张纸盖在显示器前面。
  applyScreenOptics(
    ctx,
    template,
    options.glassDim ?? 0.07,
    options.edgeShadow ?? 0.45,
    options.edgeWidth ?? 8,
    options.vignette ?? 0.28,
  );

  ctx.restore();

  return { dataUrl: canvas.toDataURL("image/png"), template, backdrop };
}

/**
 * 按模板的屏幕四边形裁切。
 *
 * 只能用多边形，不能用 rounded_rectangle 的外接框 —— 那是轴对齐矩形。
 * 斜放的屏幕四角是斜的，用外接框会把四角外的机身/背景一起盖掉，
 * 表现成「贴图浮在设备外面」。这个 bug 在 Python 原型上实测溢出了 88px。
 *
 * 圆角不在这里做：圆角要在源图坐标系里裁好再一起做透视变换，
 * 见 roundCorners()。
 */
function clipScreenArea(ctx: CanvasRenderingContext2D, template: MockupTemplate): void {
  ctx.beginPath();
  const [a, b, c, d] = template.screen;
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  ctx.clip();
}

/**
 * 提取「反光增量」层：只保留高于屏幕平均亮度的部分，基线是黑。
 *
 * 为什么不能直接把底图 screen 上去 —— 这是踩过的坑，务必看懂再改：
 *   底图屏幕若是白的（AI 生成的白屏素材基本都是），screen(白, x) = 白，
 *   贴进去的设计图会被整块冲成一片白雾。实测对比度从 38 塌到 11（跌 71%），
 *   用户原话是「颜色和本来的质感都没了」。
 *   底图屏幕若是黑玻璃，整块暗背景也会被 screen 提成灰雾，同样发灰。
 *
 * 增量法两头都对：
 *   白屏   → 每个像素都 ≈ 平均亮度 → 增量 ≈ 0 → 设计图原样保留
 *   黑玻璃 → 暗背景 ≈ 平均，只有高光高于平均 → 只有高光叠上去 → 真反光
 *
 * 返回的层基线为黑，所以配 screen 混合等价于加法，不会再抬黑场。
 */
function buildReflectionIncrement(
  backdrop: HTMLImageElement | HTMLCanvasElement,
  template: MockupTemplate,
  gain = 1,
): HTMLCanvasElement {
  const w = template.width;
  const h = template.height;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const c = out.getContext("2d", { willReadFrequently: true });
  if (!c) return out;
  c.drawImage(backdrop, 0, 0, w, h);

  const xs = template.screen.map((p) => p.x);
  const ys = template.screen.map((p) => p.y);
  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const maxX = Math.min(w, Math.ceil(Math.max(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxY = Math.min(h, Math.ceil(Math.max(...ys)));
  if (maxX - minX < 2 || maxY - minY < 2) return out;

  const image = c.getImageData(minX, minY, maxX - minX, maxY - minY);
  const data = image.data;
  const bw = maxX - minX;

  // 射线法：判断像素是否落在屏幕四边形内，只统计屏幕区的平均亮度
  const inQuad = (px: number, py: number): boolean => {
    let inside = false;
    const q = template.screen;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = q[i]!.x;
      const yi = q[i]!.y;
      const xj = q[j]!.x;
      const yj = q[j]!.y;
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  };

  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let y = 0; y < maxY - minY; y++) {
    for (let x = 0; x < bw; x++) {
      if (!inQuad(minX + x, minY + y)) continue;
      const o = (y * bw + x) * 4;
      sr += data[o]!;
      sg += data[o + 1]!;
      sb += data[o + 2]!;
      n++;
    }
  }
  if (n === 0) return out;
  const ar = sr / n;
  const ag = sg / n;
  const ab = sb / n;

  for (let y = 0; y < maxY - minY; y++) {
    for (let x = 0; x < bw; x++) {
      const o = (y * bw + x) * 4;
      if (!inQuad(minX + x, minY + y)) {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 255;
        continue;
      }
      // 负偏离截到 0 —— 只有高光留下来
      data[o] = Math.min(255, Math.max(0, (data[o]! - ar) * gain));
      data[o + 1] = Math.min(255, Math.max(0, (data[o + 1]! - ag) * gain));
      data[o + 2] = Math.min(255, Math.max(0, (data[o + 2]! - ab) * gain));
      data[o + 3] = 255;
    }
  }
  c.putImageData(image, minX, minY);
  return out;
}

/**
 * 屏幕光学：让内容真正「陷进」屏幕里，而不是像一张纸盖在显示器前面。
 *
 * 缺了这三样，四角对得再准也是贴纸：
 *   1. 玻璃吸收 —— 内容透过玻璃整体压暗一点
 *   2. 边缘内阴影 —— 窄边框在内侧投一圈暗影，这是「被边框咬住」的观感来源
 *   3. 角部暗角 —— 玻璃在四角的反射损失
 *
 * 内阴影为什么用「多次递减描边」而不是 blur：
 *   canvas 没有形态学腐蚀，造不出「内缩的遮罩」。但当前上下文已经 clip 在
 *   四边形内了，描边的一半会被裁掉，只剩内侧那半圈 —— 叠几层由宽到窄的
 *   低透明度描边，就得到了向内衰减的渐变。比操作像素便宜得多。
 */
function applyScreenOptics(
  ctx: CanvasRenderingContext2D,
  template: MockupTemplate,
  glassDim: number,
  edgeShadow: number,
  edgeWidth: number,
  vignette: number,
): void {
  const [a, b, c, d] = template.screen;
  const traceQuad = () => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
  };

  // 1. 玻璃吸收
  if (glassDim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${glassDim})`;
    ctx.fillRect(0, 0, template.width, template.height);
  }

  // 2. 角部暗角
  if (vignette > 0) {
    const r = edgeWidth * 4;
    for (const p of template.screen) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(0,0,0,${vignette})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
  }

  // 3. 边缘内阴影：由宽到窄叠几层，被 clip 裁掉外侧一半
  if (edgeShadow > 0) {
    const layers = 6;
    for (let i = 0; i < layers; i++) {
      const t = i / layers;
      traceQuad();
      ctx.lineWidth = edgeWidth * 2 * (1 - t);
      ctx.lineJoin = "round";
      ctx.strokeStyle = `rgba(0,0,0,${(edgeShadow / layers) * 1.6})`;
      ctx.stroke();
    }
  }
}

/**
 * 给源图套圆角 alpha，返回一个同尺寸的 canvas。
 *
 * 为什么在源图坐标里做：透视变换会把「轴对齐的圆角」变成一条斜向的弧，
 * 在目标坐标里画圆角是错的。先在矩形图上抠出圆角，再整体贴进四边形，
 * 弧线就跟着透视走了。
 *
 * radius 是相对源图宽度的比例，因为同一个模板可能喂进不同尺寸的产品图。
 */
function roundCorners(
  source: HTMLImageElement | HTMLCanvasElement,
  radiusRatio: number,
): HTMLCanvasElement {
  const srcW = "naturalWidth" in source ? source.naturalWidth : source.width;
  const srcH = "naturalHeight" in source ? source.naturalHeight : source.height;
  const out = document.createElement("canvas");
  out.width = srcW;
  out.height = srcH;
  const c = out.getContext("2d");
  if (!c) return out;
  c.save();
  roundRect(c, 0, 0, srcW, srcH, radiusRatio * srcW);
  c.clip();
  c.drawImage(source, 0, 0, srcW, srcH);
  c.restore();
  return out;
}

/**
 * 把源图按单应矩阵铺到屏幕四边形里 —— 逐像素反向映射，等价于
 * Photoshop 的「智能对象」/ PIL 的 Image.PERSPECTIVE。
 *
 * 为什么不用「网格拆三角形 + 仿射变换」：
 *   那是 canvas 2D 能做透视的常见偏方，但每个三角形都有自己的抗锯齿边。
 *   24×24 网格 = 1152 个三角形，边界处叠加出来的锯齿肉眼可见：底边会变成
 *   一排向下扎的尖刺，扎进下巴边框里。用户原话「图片透出电脑了」。
 *   而且三角形缝隙还会让底图从网格线里透出来。
 *
 * 反向映射一次到位：对目标区域每个像素，用逆单应问「你来自源图哪里」，
 * 双线性采样取色。没有网格、没有缝隙，边界只经过一次抗锯齿。
 */
function paintPerspective(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  h: Homography,
  template: MockupTemplate,
): void {
  const srcW = "naturalWidth" in source ? source.naturalWidth : source.width;
  const srcH = "naturalHeight" in source ? source.naturalHeight : source.height;
  if (srcW === 0 || srcH === 0) throw new Error("源图尺寸为 0");

  const sc = document.createElement("canvas");
  sc.width = srcW;
  sc.height = srcH;
  const sg = sc.getContext("2d", { willReadFrequently: true });
  if (!sg) throw new Error("拿不到源上下文");
  sg.drawImage(source, 0, 0, srcW, srcH);
  const srcData = sg.getImageData(0, 0, srcW, srcH).data;

  const xs = template.screen.map((p) => p.x);
  const ys = template.screen.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(template.width, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(template.height, Math.ceil(Math.max(...ys)));
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 1 || bh < 1) return;

  const layer = document.createElement("canvas");
  layer.width = bw;
  layer.height = bh;
  const lg = layer.getContext("2d");
  if (!lg) throw new Error("拿不到图层上下文");
  const img = lg.createImageData(bw, bh);
  const outData = img.data;

  const [a, b, c, d, e, f, g, i] = invertHomography(h);

  for (let py = 0; py < bh; py += 1) {
    const Y = y0 + py + 0.5;
    for (let px = 0; px < bw; px += 1) {
      const X = x0 + px + 0.5;
      const w = g * X + i * Y + 1;
      const u = (a * X + b * Y + c) / w;
      const v = (d * X + e * Y + f) / w;
      const o = (py * bw + px) * 4;
      if (u < 0 || u > 1 || v < 0 || v > 1) {
        outData[o + 3] = 0;
        continue;
      }
      const fx = u * srcW - 0.5;
      const fy = v * srcH - 0.5;
      const bx = Math.floor(fx);
      const by = Math.floor(fy);
      const tx = fx - bx;
      const ty = fy - by;
      const cx0 = Math.min(srcW - 1, Math.max(0, bx));
      const cy0 = Math.min(srcH - 1, Math.max(0, by));
      const cx1 = Math.min(srcW - 1, Math.max(0, bx + 1));
      const cy1 = Math.min(srcH - 1, Math.max(0, by + 1));
      const i00 = (cy0 * srcW + cx0) * 4;
      const i10 = (cy0 * srcW + cx1) * 4;
      const i01 = (cy1 * srcW + cx0) * 4;
      const i11 = (cy1 * srcW + cx1) * 4;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      outData[o] =
        srcData[i00]! * w00 + srcData[i10]! * w10 +
        srcData[i01]! * w01 + srcData[i11]! * w11;
      outData[o + 1] =
        srcData[i00 + 1]! * w00 + srcData[i10 + 1]! * w10 +
        srcData[i01 + 1]! * w01 + srcData[i11 + 1]! * w11;
      outData[o + 2] =
        srcData[i00 + 2]! * w00 + srcData[i10 + 2]! * w10 +
        srcData[i01 + 2]! * w01 + srcData[i11 + 2]! * w11;
      outData[o + 3] =
        srcData[i00 + 3]! * w00 + srcData[i10 + 3]! * w10 +
        srcData[i01 + 3]! * w01 + srcData[i11 + 3]! * w11;
    }
  }
  lg.putImageData(img, 0, 0);

  // 用 drawImage 而不是 putImageData：putImageData 无视裁剪区，
  // 会把 bbox 的四个角直接盖到屏幕外。
  ctx.drawImage(layer, x0, y0);
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  s0: Point,
  s1: Point,
  s2: Point,
  t0: Point,
  t1: Point,
  t2: Point,
): void {
  ctx.save();
  ctx.beginPath();
  // 沿三角形中心方向外扩 0.35px，盖住相邻格子的抗锯齿缝
  const cx = (t0.x + t1.x + t2.x) / 3;
  const cy = (t0.y + t1.y + t2.y) / 3;
  const inflate = (p: Point): Point => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * 0.35, y: p.y + (dy / len) * 0.35 };
  };
  const e0 = inflate(t0);
  const e1 = inflate(t1);
  const e2 = inflate(t2);
  ctx.moveTo(e0.x, e0.y);
  ctx.lineTo(e1.x, e1.y);
  ctx.lineTo(e2.x, e2.y);
  ctx.closePath();
  ctx.clip();

  const m = affineFromTriangles(s0, s1, s2, t0, t1, t2);
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

/** 解 2×3 仿射：源三角形三点 → 目标三角形三点 */
function affineFromTriangles(
  s0: Point,
  s1: Point,
  s2: Point,
  t0: Point,
  t1: Point,
  t2: Point,
): { a: number; b: number; c: number; d: number; e: number; f: number } {
  const det = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(det) < 1e-12) throw new Error("源三角形退化");
  const inv = [
    (s2.y - s0.y) / det,
    -(s1.y - s0.y) / det,
    -(s2.x - s0.x) / det,
    (s1.x - s0.x) / det,
  ];
  const e1 = { x: t1.x - t0.x, y: t1.y - t0.y };
  const e2 = { x: t2.x - t0.x, y: t2.y - t0.y };
  const a = e1.x * inv[0]! + e2.x * inv[2]!;
  const b = e1.y * inv[0]! + e2.y * inv[2]!;
  const c = e1.x * inv[1]! + e2.x * inv[3]!;
  const d = e1.y * inv[1]! + e2.y * inv[3]!;
  return {
    a,
    b,
    c,
    d,
    e: t0.x - a * s0.x - c * s0.y,
    f: t0.y - b * s0.x - d * s0.y,
  };
}
