import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { parsePptx } from "./pptx-layers.js";
import { canvaPptxToPsd, pptxToPsdInput } from "./pptx-psd.js";

function buildPptx(): Buffer {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  return Buffer.from(
    zipSync({
      "ppt/presentation.xml": strToU8(
        '<p:presentation><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
      ),
      "ppt/slides/slide1.xml": strToU8(`<p:sld><p:spTree>
        <p:sp><p:nvSpPr><p:cNvPr name="标题"/></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="952500" y="476250"/><a:ext cx="3810000" cy="476250"/></a:xfrm></p:spPr>
          <p:txBody><a:p><a:r><a:rPr sz="2400"><a:solidFill><a:srgbClr val="FF3366"/></a:solidFill></a:rPr><a:t>交付稿</a:t></a:r></a:p></p:txBody>
        </p:sp>
        <p:sp><p:nvSpPr><p:cNvPr name="色块"/></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:solidFill><a:srgbClr val="1F4FA8"/></a:solidFill></p:spPr>
        </p:sp>
        <p:pic><p:nvPicPr><p:cNvPr name="图片"/></p:nvPicPr>
          <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
          <p:spPr><a:xfrm><a:off x="1905000" y="952500"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr>
        </p:pic>
      </p:spTree></p:sld>`),
      "ppt/slides/_rels/slide1.xml.rels": strToU8(
        '<Relationships><Relationship Id="rId2" Target="../media/image1.png"/></Relationships>',
      ),
      "ppt/media/image1.png": new Uint8Array(png),
    }),
  );
}

describe("pptxToPsdInput", () => {
  it("文字→文字元素、色块→矩形、图片→带 fileId 的图片元素", () => {
    const { elements, files } = pptxToPsdInput(parsePptx(buildPptx()));
    expect(elements.map((el) => el.type)).toEqual([
      "text",
      "rectangle",
      "image",
    ]);
    expect(elements[0]!.text).toBe("交付稿");
    expect(elements[1]!.backgroundColor).toBe("#1f4fa8");
    const imageEl = elements[2]!;
    expect(Object.keys(files)).toContain(imageEl.fileId);
  });
});

describe("canvaPptxToPsd", () => {
  it("真实产出一份可读的 PSD（8BPS 头 + 三类层都算对）", async () => {
    const result = await canvaPptxToPsd(buildPptx(), { compress: true });
    expect(result.buffer.subarray(0, 4).toString("latin1")).toBe("8BPS");
    expect(result.textLayers).toBe(1);
    expect(result.shapeLayers).toBe(1);
    expect(result.imageLayers).toBe(1);
    expect(result.width).toBe(1280);
    expect(result.height).toBe(720);
  });
});
