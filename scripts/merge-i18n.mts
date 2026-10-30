/**
 * 把翻译结果追加进 i18n-dict.ts 的 EN_DICT，并报告覆盖率。
 *
 * 只加缺的键；已有的译文不覆盖（人工校对过的别被机器覆盖）。
 */
import { readFileSync, writeFileSync } from "node:fs";

const dictPath = new URL("../apps/web/src/lib/i18n-dict.ts", import.meta.url);
let dict = readFileSync(dictPath, "utf8");

const enMatch = dict.match(/export const EN_DICT: Record<string, string> = \{([\s\S]*?)\n\};/);
if (!enMatch) throw new Error("找不到 EN_DICT");

const existingKeys = new Set(
  [...enMatch[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((m) => m[1] as string),
);

let incoming: Record<string, string> = {};
try {
  incoming = JSON.parse(readFileSync(new URL("./_i18n-en.json", import.meta.url), "utf8"));
} catch {
  console.log("没有翻译结果文件，跳过写入");
}

const additions = Object.entries(incoming).filter(([zh]) => !existingKeys.has(zh));
console.log(`字典现有 ${existingKeys.size} 条，收到 ${Object.keys(incoming).length} 条，新增 ${additions.length} 条`);

if (additions.length > 0) {
  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const block = additions
    .map(([zh, en]) => `  "${escape(zh)}": "${escape(en)}",`)
    .join("\n");
  dict = dict.replace(
    /(export const EN_DICT: Record<string, string> = \{[\s\S]*?)(\n\};)/,
    `$1\n  // ---- 新功能界面（自动化翻译，如需润色直接改这里）----\n${block}$2`,
  );
  writeFileSync(dictPath, dict, "utf8");
}

// 覆盖率：代码里 t("...") 用到的中文串有多少已有译文
const { readdirSync, statSync } = await import("node:fs");
const { join } = await import("node:path");
const ROOT = new URL("../apps/web/src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const keys = new Set(
  [...dict.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((m) => (m[1] as string).replace(/\\"/g, '"')),
);
let used = 0;
let covered = 0;
const missing: string[] = [];
for (const file of walk(ROOT.replace(/\\/g, "/"))) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
    const zh = (m[1] as string).replace(/\\"/g, '"');
    if (!/[\u4e00-\u9fa5]/.test(zh)) continue;
    used++;
    if (keys.has(zh)) covered++;
    else if (missing.length < 15) missing.push(zh);
  }
}
console.log(`覆盖率：${covered}/${used} = ${((covered / used) * 100).toFixed(1)}%`);
if (missing.length) console.log(`仍缺译文（前 15）：\n  ${missing.join("\n  ")}`);