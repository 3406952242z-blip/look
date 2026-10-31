import type opentype from "opentype.js";

/**
 * 把 SVG 里的文字换成路径。
 *
 * 为什么必须做：SVG 的 <text> 只存"字符 + 字体名"，字体本身在打开的人机器上解析。
 * 客户没装这个字体 → 替换字体；刀模机/刻字机很多根本不实现 <text> → 整段文字消失。
 * Figma 导出 SVG 默认转曲（svgOutlineText 默认 true），我们原来是真 <text>，这是交付事故隐患。
 *
 * 字形数据从服务端拿 TTF（浏览器拿到的是 woff2，opentype.js 解析不了）。
 * 某个字体取不到时**保留那个 text 节点**并计数 —— 宁可如实说"这几段没转"，也不能悄悄丢字。
 */

const fontCache = new Map<string, Promise<opentype.Font | null>>();

export function clearOutlineFontCache(): void {
  fontCache.clear();
}

export type OutlineFontSource = (family: string, weight: number) => string;

async function loadFont(
  family: string,
  weight: number,
  fontUrl: OutlineFontSource,
): Promise<opentype.Font | null> {
  const key = `${family.toLowerCase()}@${weight}`;
  const hit = fontCache.get(key);
  if (hit) return hit;
  const job = (async () => {
    try {
      const response = await fetch(fontUrl(family, weight));
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      // 动态 import：不转曲就不该为它付首屏体积，也避免 opentype 的 Node 分支污染客户端打包
      const { default: opentypeRuntime } = await import("opentype.js");
      return opentypeRuntime.parse(buffer);
    } catch {
      return null;
    }
  })();
  fontCache.set(key, job);
  return job;
}

function parseFamily(value: string | null): string {
  if (!value) return "";
  return value.split(",")[0]!.replace(/["']/g, "").trim();
}

export type OutlineResult = {
  markup: string;
  outlined: number;
  kept: number;
  keptFamilies: string[];
};

export async function outlineSvgText(
  markup: string,
  fontUrl: OutlineFontSource,
): Promise<OutlineResult> {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const nodes = [...doc.querySelectorAll("text")];
  let outlined = 0;
  let kept = 0;
  const keptFamilies = new Set<string>();

  for (const node of nodes) {
    const family = parseFamily(
      node.getAttribute("font-family") ?? node.getAttribute("style"),
    );
    const weight = /bold|700/i.test(
      `${node.getAttribute("font-weight") ?? ""} ${node.getAttribute("style") ?? ""}`,
    )
      ? 700
      : 400;
    const fontSize = Number.parseFloat(node.getAttribute("font-size") ?? "0");
    const content = node.textContent ?? "";
    const font = family ? await loadFont(family, weight, fontUrl) : null;

    if (
      !font ||
      !Number.isFinite(fontSize) ||
      fontSize <= 0 ||
      content.length === 0
    ) {
      kept += 1;
      keptFamilies.add(family || "(no font-family)");
      continue;
    }

    const x = Number.parseFloat(node.getAttribute("x") ?? "0");
    const y = Number.parseFloat(node.getAttribute("y") ?? "0");
    const anchor = node.getAttribute("text-anchor");
    const advance = font.getAdvanceWidth(content, fontSize);
    const dx =
      anchor === "middle" ? -advance / 2 : anchor === "end" ? -advance : 0;

    const paths = font.getPaths(
      content,
      (Number.isFinite(x) ? x : 0) + dx,
      Number.isFinite(y) ? y : 0,
      fontSize,
    );
    const d = paths
      .map((path) => path.toPathData(2))
      .filter((segment) => segment.length > 0)
      .join(" ");
    if (!d) {
      kept += 1;
      keptFamilies.add(family);
      continue;
    }

    const outline = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    outline.setAttribute("d", d);
    outline.setAttribute("fill", node.getAttribute("fill") ?? "#000000");
    for (const attr of [
      "transform",
      "opacity",
      "fill-opacity",
      "clip-path",
      "mask",
    ]) {
      const value = node.getAttribute(attr);
      if (value) outline.setAttribute(attr, value);
    }
    node.parentNode?.replaceChild(outline, node);
    outlined += 1;
  }

  return {
    markup: new XMLSerializer().serializeToString(doc),
    outlined,
    kept,
    keptFamilies: [...keptFamilies],
  };
}
