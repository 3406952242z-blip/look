import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { parsePptx } from "./pptx-layers.js";

/** 造一份最小 PPTX：一页、一个文本框、一个色块、一张 1x1 PNG */
function buildPptx(): Buffer {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const files: Record<string, Uint8Array> = {
    "ppt/presentation.xml": strToU8(
      '<?xml version="1.0"?><p:presentation xmlns:p="p"><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
    ),
    "ppt/slides/slide1.xml": strToU8(`<?xml version="1.0"?>
<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
  <p:sp><p:nvSpPr><p:cNvPr id="2" name="标题框"/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="952500" y="476250"/><a:ext cx="3810000" cy="476250"/></a:xfrm></p:spPr>
    <p:txBody><a:p><a:r><a:rPr sz="2400" b="1"><a:solidFill><a:srgbClr val="FF3366"/></a:solidFill></a:rPr><a:t>Hello 交付</a:t></a:r></a:p></p:txBody>
  </p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="3" name="色块"/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:solidFill><a:srgbClr val="1F4FA8"/></a:solidFill></p:spPr>
  </p:sp>
  <p:pic><p:nvPicPr><p:cNvPr id="4" name="图片 1"/></p:nvPicPr>
    <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
    <p:spPr><a:xfrm><a:off x="1905000" y="952500"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr>
  </p:pic>
</p:spTree></p:cSld></p:sld>`),
    "ppt/slides/_rels/slide1.xml.rels": strToU8(
      '<?xml version="1.0"?><Relationships><Relationship Id="rId2" Target="../media/image1.png"/></Relationships>',
    ),
    "ppt/media/image1.png": new Uint8Array(png),
  };
  return Buffer.from(zipSync(files));
}

describe("parsePptx", () => {
  const parsed = parsePptx(buildPptx());

  it("读得出画布尺寸（EMU → px，96dpi）", () => {
    expect(parsed.width).toBe(1280);
    expect(parsed.height).toBe(720);
  });

  it("三种层都能认出来，且按文档顺序", () => {
    expect(parsed.layers.map((l) => l.kind)).toEqual([
      "text",
      "shape",
      "image",
    ]);
  });

  it("文字层带内容/字号/颜色/位置", () => {
    const text = parsed.layers[0]!;
    if (text.kind !== "text") throw new Error("expected text");
    expect(text.text).toBe("Hello 交付");
    expect(text.fontSize).toBe(24);
    expect(text.color).toBe("#ff3366");
    expect(text.name).toBe("标题框");
    // 952500 EMU = 100px
    expect(Math.round(text.x)).toBe(100);
    expect(Math.round(text.width)).toBe(400);
  });

  it("色块是 shape 带颜色，图片带原始字节", () => {
    const shape = parsed.layers[1]!;
    if (shape.kind !== "shape") throw new Error("expected shape");
    expect(shape.color).toBe("#1f4fa8");

    const image = parsed.layers[2]!;
    if (image.kind !== "image") throw new Error("expected image");
    expect(image.mimeType).toBe("image/png");
    expect(image.bytes.length).toBeGreaterThan(60);
  });

  it("没有 slide 也不炸，返回空层而不是抛错", () => {
    const empty = parsePptx(
      Buffer.from(zipSync({ "ppt/presentation.xml": strToU8("<p/>") })),
    );
    expect(empty.layers).toEqual([]);
  });
});
