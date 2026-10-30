/**
 * 规范化 i18n-dict.ts：把两个块的键值对各自去重、剔除串台的条目，重新生成文件。
 *
 * 触发原因：自动追加时落错过块，同一个 key 在 EN_DICT 里出现两次，TS1117 直接编译不过。
 */
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("../apps/web/src/lib/i18n-dict.ts", import.meta.url);
const src = readFileSync(path, "utf8");

type Pair = [string, string];

/** 解析一个 `{ ... }` 块里的键值对，支持跨行值、带引号或不带引号的键 */
function parseBlock(block: string): Pair[] {
  const pairs: Pair[] = [];
  const lines = block.split("\n");
  let buffer: string | null = null;

  const flush = () => {
    if (!buffer) return;
    const text = buffer.trim().replace(/,$/, "").trim();
    const m = text.match(/^(?:"((?:[^"\\]|\\.)*)"|([^:]+?))\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/s);
    if (m) {
      const key = (m[1] ?? m[2] ?? "").trim();
      const raw = m[3] ?? "";
      const value = raw.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, "\\");
      if (key && value) pairs.push([key, value]);
    }
    buffer = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//")) continue;
    buffer = buffer ? `${buffer}\n${trimmed}` : trimmed;
    // 值结束：本行以逗号结尾且引号配平
    if (buffer.trimEnd().endsWith(",") && (buffer.match(/"/g) ?? []).length % 2 === 0) flush();
  }
  flush();
  return pairs;
}

const enMatch = src.match(/export const EN_DICT: Record<string, string> = \{([\s\S]*?)\n\};/);
const zhMatch = src.match(/export const ZH_DICT: Record<string, string> = \{([\s\S]*?)\n\};/);
if (!enMatch || !zhMatch) throw new Error("找不到字典块");

const cjk = /[\u4e00-\u9fa5]/;

const enPairs = new Map<string, string>();
for (const [key, value] of parseBlock(enMatch[1])) {
  if (enPairs.has(key)) continue;
  enPairs.set(key, value);
}
const zhPairs = new Map<string, string>();
for (const [key, value] of parseBlock(zhMatch[1])) {
  // ZH_DICT 是英文原文 -> 中文；键里带中文说明是串台的，丢掉
  if (cjk.test(key)) continue;
  if (!cjk.test(value)) continue;
  if (zhPairs.has(key)) continue;
  zhPairs.set(key, value);
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const quote = (map: Map<string, string>) =>
  [...map.entries()].map(([k, v]) => `  "${esc(k)}": "${esc(v)}",`).join("\n");

const out = `/**
 * zh -> en 与 en -> zh 双向字典，键就是界面上的原文字符串。
 * t("中文原文") 在这里查英文；反过来查中文。缺词条时 t() 原样返回，不会报错。
 *
 * 由 scripts/normalize-i18n-dict.mts 规范化生成，手工编辑也安全（重复键会被去重）。
 */
export const EN_DICT: Record<string, string> = {
${quote(enPairs)}
};

export const ZH_DICT: Record<string, string> = {
${quote(zhPairs)}
};
`;

writeFileSync(path, out, "utf8");
console.log(`EN_DICT ${enPairs.size} 条，ZH_DICT ${zhPairs.size} 条`);