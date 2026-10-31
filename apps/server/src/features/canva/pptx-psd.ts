import {
  type CanvasFileRecord,
  type PsdElement,
  buildPsd,
} from "../export/psd-export.js";

import { type PptxImport, parsePptx } from "./pptx-layers.js";

/**
 * 可画设计 → 分层 PSD。
 *
 * 链路：Canva 导出 PPTX → 解析出文字/图形/图片 → 喂给已有的 PSD 写入器。
 * 文字是真的文字层（可改），图片是原图（不是截图），位置来自 XML 而不是猜的。
 */

export function pptxToPsdInput(parsed: PptxImport): {
  elements: PsdElement[];
  files: CanvasFileRecord;
} {
  const elements: PsdElement[] = [];
  const files: CanvasFileRecord = {};

  parsed.layers.forEach((layer, index) => {
    const id = `canva-${index}`;
    if (layer.kind === "text") {
      elements.push({
        id,
        type: "text",
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        text: layer.text,
        fontSize: layer.fontSize,
        strokeColor: layer.color,
        // 0 = 未知，交给 psdFontName 按内容判断中西文
        fontFamily: 0,
      });
      return;
    }
    if (layer.kind === "shape") {
      elements.push({
        id,
        type: "rectangle",
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        backgroundColor: layer.color,
      });
      return;
    }
    const fileId = `canva-file-${index}`;
    files[fileId] = {
      dataURL: `data:${layer.mimeType};base64,${layer.bytes.toString("base64")}`,
      mimeType: layer.mimeType,
    };
    elements.push({
      id,
      type: "image",
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      fileId,
    });
  });

  return { elements, files };
}

export async function canvaPptxToPsd(
  pptxBytes: Buffer,
  options: { compress?: boolean } = {},
): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
  layers: number;
  skipped: number;
  textLayers: number;
  imageLayers: number;
  shapeLayers: number;
}> {
  const parsed = parsePptx(pptxBytes);
  const { elements, files } = pptxToPsdInput(parsed);
  const result = await buildPsd({
    elements,
    files,
    background: "#ffffff",
    ...(options.compress === true ? { compress: true } : {}),
  });
  return {
    buffer: result.buffer,
    width: parsed.width,
    height: parsed.height,
    layers: parsed.layers.length,
    skipped: parsed.skipped,
    textLayers: result.textLayers,
    imageLayers: result.imageLayers,
    shapeLayers: result.shapeLayers,
  };
}
