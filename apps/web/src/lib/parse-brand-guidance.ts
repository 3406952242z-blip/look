/**
 * 从「品牌指引」的自然语言里提取结构化资产。
 *
 * 为什么需要这一步：品牌指引是一个 textarea，用户在里面写得很具体 ——
 *
 *     配色：主色 #C9A96E（暖金，用于强调与描边）；底色 #FAF8F4（米白，占画面 80%）；
 *     文字 #1A1A1A（墨黑，不纯黑）。
 *     字体：标题思源黑体 Bold，正文思源黑体 Regular。
 *
 * 但下面的「配色」「字体」是两个独立的数据表，一段文本进不去。结果就是指引写得
 * 再有条理，色板模块仍然是空的，生成时也读不到颜色。
 *
 * 这个解析器只做一件事：把文本里已经写明白的东西抬成资产，不做推测。
 * 认不出来的就不返回 —— 宁可少提，不要编一个用户没写过的颜色。
 */

export interface ParsedColor {
  name: string;
  hex: string;
}

export interface ParsedFont {
  role: string;
  name: string;
}

export interface ParsedGuidance {
  colors: ParsedColor[];
  fonts: ParsedFont[];
}

const HEX_RE = /[#＃]([0-9a-fA-F]{6})\b/g;

/** 颜色前面通常跟着一个中文角色词，取紧邻的 2–4 个字。 */
const COLOR_ROLE_HINTS = [
  "主色",
  "辅色",
  "辅助色",
  "底色",
  "背景色",
  "文字",
  "正文色",
  "强调色",
  "点缀色",
  "描边色",
  "禁用色",
  "警示色",
];

/** 从 hex 前面的一小段文字里找出角色名。找不到就用「颜色 N」。 */
function roleBefore(text: string, index: number): string | null {
  // hex 前面通常隔一个空格或括号，先把尾部的空白和标点削掉，
  // 否则 endsWith("主色") 永远不成立 —— 因为窗口是以空格结尾的。
  const window = text
    .slice(Math.max(0, index - 12), index)
    .replace(/[\s：:；;，,、（(【[]+$/, "");
  // 从后往前找，越近越可能是这个颜色的标签
  for (let i = window.length - 1; i >= 0; i -= 1) {
    const tail = window.slice(i);
    const hit = COLOR_ROLE_HINTS.find((h) => tail.endsWith(h));
    if (hit) return hit;
  }
  return null;
}

export function parseGuidanceColors(text: string | null): ParsedColor[] {
  if (!text) return [];
  const out: ParsedColor[] = [];
  const seen = new Set<string>();

  for (const m of text.matchAll(HEX_RE)) {
    const digits = m[1];
    if (!digits) continue;
    const hex = `#${digits.toUpperCase()}`;
    if (seen.has(hex)) continue;
    seen.add(hex);
    const role = roleBefore(text, m.index ?? 0);
    out.push({ name: role ?? `颜色 ${out.length + 1}`, hex });
  }

  return out;
}

/** 「字体：标题思源黑体 Bold，正文思源黑体 Regular；字重只用一个层级差」 */
export function parseGuidanceFonts(text: string | null): ParsedFont[] {
  if (!text) return [];

  const block = text.match(/字体\s*[：:]\s*([^\n。；;]+)/);
  const body = block?.[1];
  if (!body) return [];

  const items = body
    .split(/[，,、]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: ParsedFont[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const m = item.match(/^(标题|正文|副标|正文二级|数字|英文)\s*(.+)$/);
    const role = m?.[1] ?? "正文";
    const name = (m?.[2] ?? item).trim();
    if (!name || name.length > 40) continue;
    const key = `${role}::${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ role, name });
  }

  return out;
}

export function parseGuidance(text: string | null): ParsedGuidance {
  return {
    colors: parseGuidanceColors(text),
    fonts: parseGuidanceFonts(text),
  };
}