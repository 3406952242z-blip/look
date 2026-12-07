// 样机模板：真实照片素材 + 屏幕区域标定。
//
// 素材不进安装包。原因和做法：
//   - 手画设备轮廓（圆角矩形涂深灰）骗不了人：样机的价值在屏幕反光、环境光、
//     材质和景深，那些只有实拍照片有。
//   - 但真实素材每张 500KB–2MB，六张就十几 MB，全塞进安装包不合理。
//   - 所以素材以「远程 URL + 本地缓存」的形式存在：安装包里只有这张表（几 KB），
//     第一次用到时下载并缓存，之后离线可用。
//
// 素材来源要求：Unsplash License / CC0 这类允许再分发的授权。
// CC0 站（LibreShot 等）大多禁止外链，也不能替用户托管 —— 所以默认从本仓
// GitHub Release 取（GitHub 承担带宽），用户可替换成自己的 URL。
//
// 坐标系：素材图自己的像素尺寸（width × height），原点左上。
// screen 四点顺序固定：TL、TR、BR、BL —— 顺序错了贴图会翻转。

export interface Point {
  x: number;
  y: number;
}

export type ScreenQuad = [Point, Point, Point, Point];

export interface MockupTemplate {
  id: string;
  labelZh: string;
  labelEn: string;
  /** 素材原始像素尺寸，用于算缩放比和缓存键 */
  width: number;
  height: number;
  /** 素材图地址。可以是 GitHub Release、对象存储、用户自填 */
  sourceUrl: string;
  /** 屏幕区域四角，像素坐标，顺序 TL、TR、BR、BL */
  screen: ScreenQuad;
  /** 屏幕上要不要圆角（手机/平板有，纸张没有） */
  screenRadius: number;
  /** 屏幕区域在照片里的亮度倾向，用来决定贴图要不要压暗：-1 很暗，0 中性，1 很亮 */
  screenExposure: number;
}

/** 圆角矩形路径。Canvas 的 roundRect 不是所有环境都有，自己画一份更稳。 */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/**
 * 素材基址：走本仓自己的静态资源，随仓库一起走。
 *
 * 曾经指向 cdn.jsdelivr.net/gh/<本仓>/… 与 raw.githubusercontent.com，两个问题：
 * ① 私有仓库的 jsDelivr / raw 一律 404 —— 这个功能从来没真的加载成功过；
 * ② 就算仓库转公开，别人 fork 出去的实例仍会去请求原作者的仓库，
 *    原作者删仓、改名或转私有，所有人的样机功能一起碎。
 * 四张底图合计约 900KB，换来「零外部依赖」值这个体积。
 */
export const MOCKUP_ASSET_BASE = "/mockup";

/**
 * 备用源。本地静态资源没有「另一个源」可回退，保留这个符号只是让
 * `loadTemplateImage` 的重试逻辑保持单一形状，值刻意与基址相同。
 */
export const MOCKUP_ASSET_FALLBACK_BASE = "/mockup";

/**
 * 内置模板。这里的 screen 坐标是对应实拍照片里屏幕的四个角，
 * 换照片必须重新标定 —— 坐标写错的后果是图贴歪，而不是报错。
 */
export const MOCKUP_TEMPLATES: readonly MockupTemplate[] = [
  {
    id: "laptop-desk",
    labelZh: "笔记本 · 桌面",
    labelEn: "Laptop on desk",
    width: 1536,
    height: 1024,
    sourceUrl: `${MOCKUP_ASSET_BASE}/laptop.jpg`,
    // 梯度法逐边标定：垂直于每条边扫亮度跳变最大的位置，拟合四条直线求交点。
    // 绝对阈值法在这里会失效 —— 屏幕左下角有暗角，会被误判成边框。
    screen: [
      { x: 556, y: 96 },
      { x: 1232, y: 135 },
      { x: 1162, y: 658 },
      { x: 493, y: 549 },
    ],
    screenRadius: 3,
    screenExposure: 0,
  },
  {
    id: "phone-hand",
    labelZh: "手机 · 立置",
    labelEn: "Phone standing",
    width: 1024,
    height: 1024,
    sourceUrl: `${MOCKUP_ASSET_BASE}/phone.jpg`,
    screen: [
      { x: 366, y: 207 },
      { x: 656, y: 207 },
      { x: 656, y: 827 },
      { x: 366, y: 827 },
    ],
    screenRadius: 26,
    screenExposure: 0,
  },
  {
    id: "poster-wall",
    labelZh: "海报 · 墙面",
    labelEn: "Poster on wall",
    width: 1024,
    height: 1536,
    sourceUrl: `${MOCKUP_ASSET_BASE}/poster.jpg`,
    screen: [
      { x: 248, y: 419 },
      { x: 774, y: 419 },
      { x: 774, y: 1133 },
      { x: 248, y: 1133 },
    ],
    screenRadius: 0,
    screenExposure: 0,
  },
  {
    id: "card-table",
    labelZh: "名片 · 桌面",
    labelEn: "Card on table",
    width: 1536,
    height: 1024,
    sourceUrl: `${MOCKUP_ASSET_BASE}/card.jpg`,
    screen: [
      { x: 397, y: 267 },
      { x: 1150, y: 268 },
      { x: 1154, y: 738 },
      { x: 395, y: 739 },
    ],
    screenRadius: 4,
    screenExposure: 0,
  },
];

export function findMockupTemplate(id: string): MockupTemplate | null {
  return MOCKUP_TEMPLATES.find((t) => t.id === id) ?? null;
}
