import { unzipSync } from "fflate";

/**
 * 把一份 PPTX 拆回图层。
 *
 * 为什么是 PPTX：可画（Canva）导出的 PPTX 里，文字还是文字、图形还是矢量、图片还是原图，
 * 位置尺寸都在 XML 里。比起"截图再让 AI 猜层"，这是**读回来的事实**，不是猜的。
 * PDF 也一样，但 PPTX 的 XML 结构比 PDF 内容流好解析得多。
 *
 * 坐标系：PowerPoint 用 EMU，914400 EMU = 1 英寸，96dpi 下 9525 EMU = 1px。
 */

const EMU_PER_PX = 9525;

export type PptxLayer =
  | {
      kind: "text";
      name: string;
      x: number;
      y: number;
      width: number;
      height: number;
      text: string;
      fontSize: number;
      color: string;
      bold: boolean;
    }
  | {
      kind: "shape";
      name: string;
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
    }
  | {
      kind: "image";
      name: string;
      x: number;
      y: number;
      width: number;
      height: number;
      bytes: Buffer;
      mimeType: string;
    };

export type PptxImport = {
  width: number;
  height: number;
  layers: PptxLayer[];
  skipped: number;
};

function emu(value: string | undefined): number {
  const n = Number.parseFloat(value ?? "0");
  return Number.isFinite(n) ? n / EMU_PER_PX : 0;
}

function attr(xml: string, name: string): string | undefined {
  return new RegExp(`${name}="([^"]*)"`).exec(xml)?.[1];
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** 从 <a:off>/<a:ext> 里取框；PPTX 的 spPr/xfrm 就在标签自己身上 */
function readBox(
  xml: string,
): { x: number; y: number; width: number; height: number } | null {
  const off = /<a:off\b[^>]*>/.exec(xml)?.[0];
  const ext = /<a:ext\b[^>]*>/.exec(xml)?.[0];
  if (!off || !ext) return null;
  return {
    x: emu(attr(off, "x")),
    y: emu(attr(off, "y")),
    width: emu(attr(ext, "cx")),
    height: emu(attr(ext, "cy")),
  };
}

function solidColor(xml: string): string | null {
  const match = /<a:solidFill>\s*<a:srgbClr val="([0-9a-fA-F]{6})"/.exec(xml);
  return match ? `#${match[1]!.toLowerCase()}` : null;
}

function mimeOf(name: string): string {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.jpe?g$/i.test(name)) return "image/jpeg";
  if (/\.gif$/i.test(name)) return "image/gif";
  if (/\.webp$/i.test(name)) return "image/webp";
  return "application/octet-stream";
}

/** 一层层剥：先找 slide 尺寸，再按文档顺序把每个 sp / pic 变成图层 */
export function parsePptx(bytes: Buffer): PptxImport {
  const files = unzipSync(new Uint8Array(bytes));
  const read = (path: string): string | null => {
    const file = files[path];
    return file ? Buffer.from(file).toString("utf8") : null;
  };

  const presentation = read("ppt/presentation.xml") ?? "";
  const sizeTag = /<p:sldSz\b[^>]*>/.exec(presentation)?.[0] ?? "";
  const width = Math.round(emu(attr(sizeTag, "cx"))) || 1280;
  const height = Math.round(emu(attr(sizeTag, "cy"))) || 720;

  const slideNames = Object.keys(files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const target = slideNames[0] ? read(slideNames[0]) : null;
  if (!target) return { width, height, layers: [], skipped: 0 };

  const relsPath = slideNames[0]!.replace("slides/", "slides/_rels/") + ".rels";
  const rels = read(relsPath) ?? "";
  const relMap = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = match[0];
    const id = attr(tag, "Id");
    const target2 = attr(tag, "Target");
    if (id && target2) relMap.set(id, target2.replace(/^\.\.\//, "ppt/"));
  }

  const layers: PptxLayer[] = [];
  let skipped = 0;

  // 只处理最外层：sp（图形/文本框）与 pic（图片）。组合内部的形状先不递归 ——
  // 递归能做，但组内坐标系是相对父组的，搞错会整体错位，宁可少拆不拆错。
  for (const match of target.matchAll(/<p:(sp|pic)\b[\s\S]*?<\/p:\1>/g)) {
    const block = match[0];
    const kind = match[1] as "sp" | "pic";
    const box = readBox(block);
    if (!box || box.width < 1 || box.height < 1) {
      skipped += 1;
      continue;
    }
    const name = decodeXml(
      /<p:cNvPr\b[^>]*name="([^"]*)"/.exec(block)?.[1] ?? kind,
    );

    if (kind === "pic") {
      const id = attr(
        /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(block)?.[0] ?? "",
        "r:embed",
      );
      const mediaPath = id ? relMap.get(id) : undefined;
      const media = mediaPath ? files[mediaPath] : undefined;
      if (!media) {
        skipped += 1;
        continue;
      }
      layers.push({
        kind: "image",
        name,
        ...box,
        bytes: Buffer.from(media),
        mimeType: mimeOf(mediaPath!),
      });
      continue;
    }

    const paragraphTexts = [...block.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map((p) =>
        [...p[1]!.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
          .map((t) => decodeXml(t[1]!))
          .join(""),
      )
      .filter((line) => line.length > 0);
    const text = paragraphTexts.join("\n");

    if (text.length > 0) {
      const runProps = /<a:rPr\b[^>]*>/.exec(block)?.[0] ?? "";
      const sizePt = Number.parseFloat(attr(runProps, "sz") ?? "0") / 100;
      const endProps = /<a:endParaRPr\b[^>]*>/.exec(block)?.[0] ?? "";
      const fallbackPt = Number.parseFloat(attr(endProps, "sz") ?? "0") / 100;
      const fontSize =
        sizePt ||
        fallbackPt ||
        Math.max(
          8,
          Math.round(box.height / Math.max(1, paragraphTexts.length) / 1.4),
        );
      layers.push({
        kind: "text",
        name,
        ...box,
        text,
        fontSize,
        color: solidColor(block) ?? "#000000",
        bold: /\bb="1"/.test(runProps),
      });
      continue;
    }

    const color = solidColor(block);
    if (color) {
      layers.push({ kind: "shape", name, ...box, color });
    } else {
      skipped += 1;
    }
  }

  return { width, height, layers, skipped };
}
