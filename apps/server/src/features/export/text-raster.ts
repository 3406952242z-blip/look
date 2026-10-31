import { GlobalFonts, createCanvas } from "@napi-rs/canvas";

import { FONT_CACHE_FILE, loadFontFile } from "../fonts/font-file.js";

/**
 * 给 PSD 的文字层渲染一张位图当兜底。
 *
 * 为什么必须做：ag-psd 自己文档里写了 —— 没有像素数据的文字层，Photoshop 打开会弹
 * "要求更新文字图层"，选 No 就留下一个坏状态；而且文字层的字体只按名字匹配，
 * 用户没装那个字体就是替换。Photoshop 自己保存的文字层是"文字对象 + 位图"双份，
 * 我们照做：文字仍然可编辑，但显示不依赖对方字体，也不会弹窗。
 */

const LINE_HEIGHT = 1.25;
const registered = new Set<string>();

export type TextRasterInput = {
  text: string;
  fontSize: number;
  color: string;
  font: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type TextRaster = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

function cssColor(hex: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return "#000000";
  const value = match[1];
  return `#${value}`;
}

export async function rasterizeTextLayer(
  input: TextRasterInput,
): Promise<TextRaster | null> {
  const width = Math.max(1, Math.ceil(input.right - input.left));
  const height = Math.max(1, Math.ceil(input.bottom - input.top));
  // 字体取不到就返回 null：调用方保留纯文字层并计数，不能因为字体废掉整次导出
  const font = await loadFontFile(
    input.font,
    /bold/i.test(input.font) ? 700 : 400,
  );
  if (!font) return null;

  const alias = `look-${font.key}`;
  if (!registered.has(alias)) {
    const ok = GlobalFonts.registerFromPath(FontPath(font.key), alias);
    if (!ok) return null;
    registered.add(alias);
  }

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  ctx.font = `${input.fontSize}px "${alias}"`;
  ctx.fillStyle = cssColor(input.color);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const lines = input.text.split("\n");
  lines.forEach((line, index) => {
    const baseline =
      input.fontSize * 0.9 + index * input.fontSize * LINE_HEIGHT;
    ctx.fillText(line, 0, baseline);
  });

  const image = ctx.getImageData(0, 0, width, height);
  return { width, height, data: image.data };
}

/** 缓存目录里的字体文件路径（loadFontFile 已落盘，这里只是拼路径） */
function FontPath(key: string): string {
  return FONT_CACHE_FILE(key);
}
