/**
 * 多尺寸派生：把画布上的一张图，按投放位比例派生出一排副本。
 *
 * 为什么不是"重新生成 N 次"：两家竞品（TapNow 的「改成各平台尺寸」、Lovart 的多尺寸母版）
 * 都是同一个母版派生的，而且 TapNow 明确不为此计费。重新跑模型既费钱又会变样——
 * 客户要的是同一张画面在不同尺寸下投放，不是五张不同的图。
 *
 * 实现上不处理像素：Excalidraw 的图片元素本来就有 `crop`（归一化到原图 0–1 的裁剪框），
 * 裁成目标比例后元素自身的 width/height 同步缩放，导出时按裁剪区渲染。
 * 所以这个动作是纯几何变换：不下载、不重绘、不消耗积分、瞬时完成、可撤销。
 */

export type SizePreset = {
  /** 稳定标识，写进 customData 便于追溯 */
  id: string;
  /** 给用户看的名字（中文，UI 层再用 t() 翻译） */
  label: string;
  /** 宽 / 高 */
  ratio: number;
};

export const SIZE_PRESETS: SizePreset[] = [
  { id: "1:1", label: "1:1 方图", ratio: 1 },
  { id: "4:5", label: "4:5 竖版", ratio: 4 / 5 },
  { id: "3:4", label: "3:4 小红书", ratio: 3 / 4 },
  { id: "16:9", label: "16:9 横版", ratio: 16 / 9 },
  { id: "9:16", label: "9:16 竖屏", ratio: 9 / 16 },
];

export type CropRect = { x: number; y: number; width: number; height: number };

export type DerivedGeometry = {
  /** 归一化裁剪框，喂给 Excalidraw 元素的 crop 字段 */
  crop: CropRect;
  /** 派生元素在画布上的显示尺寸 */
  width: number;
  height: number;
};

/** 浮点误差容忍：裁剪框必须严格落在 [0,1] 内，否则 Excalidraw 会算出负宽或空白边 */
const EPSILON = 1e-9;

function clamp01(value: number): number {
  if (value < EPSILON) return 0;
  if (value > 1 - EPSILON) return 1;
  return value;
}

/**
 * 计算把 width×height 的显示区域裁成 targetRatio 时，需要保留的归一化区域。
 *
 * 策略是 cover（保留尽可能多的像素）：只裁掉超出的那一维，另一维保留 100%，缺口居中。
 * 例如 16:9 的横图要 1:1：保留整高，宽度裁到 h/w 的比例，左右各裁一半。
 */
export function computeCropForAspect(
  width: number,
  height: number,
  targetRatio: number,
): DerivedGeometry {
  if (
    !(width > 0) ||
    !(height > 0) ||
    !(targetRatio > 0) ||
    !Number.isFinite(targetRatio)
  ) {
    return {
      crop: { x: 0, y: 0, width: 1, height: 1 },
      width: Math.max(width, 0),
      height: Math.max(height, 0),
    };
  }

  const currentRatio = width / height;
  let cropWidthFraction = 1;
  let cropHeightFraction = 1;

  if (currentRatio > targetRatio) {
    // 太宽：保留整高，横向裁
    cropWidthFraction = targetRatio / currentRatio;
  } else if (currentRatio < targetRatio) {
    // 太高：保留整宽，纵向裁
    cropHeightFraction = currentRatio / targetRatio;
  }

  const crop: CropRect = {
    x: clamp01((1 - cropWidthFraction) / 2),
    y: clamp01((1 - cropHeightFraction) / 2),
    width: clamp01(cropWidthFraction),
    height: clamp01(cropHeightFraction),
  };

  return {
    crop,
    width: Math.max(1, Math.round(width * crop.width)),
    height: Math.max(1, Math.round(height * crop.height)),
  };
}

/** 派生出来的元素排版：第一行从源元素右侧开始，4 个一行，超出换行对齐源元素左边 */
const GAP = 40;
const PER_ROW = 4;

/**
 * @param source 源元素（位置与显示尺寸）
 * @param widths 已排定的派生元素宽度（按派生顺序）
 * @param index  当前要放的是第几个
 */
export function layoutDerivedPosition(
  source: { x: number; y: number; width: number; height: number },
  widths: number[],
  index: number,
): { x: number; y: number } {
  const row = Math.floor(index / PER_ROW);
  const column = index % PER_ROW;

  let x: number;
  if (row === 0) {
    // 第一行贴着源元素右边开始
    x = source.x + source.width + GAP;
    for (let i = 0; i < column; i++) x += (widths[i] ?? 0) + GAP;
  } else {
    // 第二行起与源元素左边缘对齐，避免一路向右跑出视野
    x = source.x;
    const rowStart = row * PER_ROW;
    for (let i = 0; i < column; i++) x += (widths[rowStart + i] ?? 0) + GAP;
  }

  const y = source.y + row * (source.height + GAP);
  return { x: Math.round(x), y: Math.round(y) };
}
