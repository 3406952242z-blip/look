/**
 * i18n 覆盖率审计：哪些界面还写死中文、哪些已经走 t()。
 * 只统计「看起来是给人看的字符串」，不数注释和日志。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";

const ROOT = "apps/web/src";
const CJK = /[\u4e00-\u9fa5]/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(full);
  }
  return out;
}

/** 去掉注释、import、console 后再数中文串 */
function visibleChinese(source: string): string[] {
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => {
      const s = line.trim();
      return !s.startsWith("//") && !s.startsWith("*") && !s.startsWith("import ");
    })
    .join("\n");
  const strings: string[] = [];
  for (const m of stripped.matchAll(/["'`]([^"'`\n]{1,120})["'`]/g)) {
    const text = m[1] ?? "";
    if (CJK.test(text) && !/^[\s\W]*$/.test(text)) strings.push(text);
  }
  return strings;
}

const files = walk(ROOT);
const rows: Array<{ file: string; total: number; untranslated: number }> = [];
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const chinese = visibleChinese(src);
  if (chinese.length === 0) continue;
  // 已经包进 t("...") 的算已翻译
  const translated = [...src.matchAll(/\bt\(\s*["'`]([^"'`]+)["'`]/g)].length;
  const untranslated = Math.max(0, chinese.length - translated);
  // Windows 上 join() 产出反斜杠，之前用 "${ROOT}/" 去前缀永远失败，
  // 于是所有明细（页面/组件 Top15）都是空的 —— 报告里只剩一个总数。
  const rel = file.split(sep).join("/").replace(/^apps\/web\/src\//, "");
  rows.push({ file: rel, total: chinese.length, untranslated });
}

rows.sort((a, b) => b.untranslated - a.untranslated);
const pages = rows.filter((r) => r.file.startsWith("app/"));
const comps = rows.filter((r) => r.file.startsWith("components/"));

console.log(`文件 ${rows.length} 个含中文；未走 t() 的中文串合计 ${rows.reduce((n, r) => n + r.untranslated, 0)}`);
console.log("\n=== 页面（未翻译数从多到少）===");
for (const r of pages.slice(0, 18)) console.log(`${String(r.untranslated).padStart(4)} / ${String(r.total).padStart(3)}  ${r.file}`);
console.log("\n=== 组件 Top 15 ===");
for (const r of comps.slice(0, 15)) console.log(`${String(r.untranslated).padStart(4)} / ${String(r.total).padStart(3)}  ${r.file}`);

// 已接入 i18n 的文件
const wired = files.filter((f) => /useI18n|useLocale|from "@\/lib\/i18n"/.test(readFileSync(f, "utf8")));
console.log(`\n=== 已接入 i18n 的 ${wired.length} 个文件 ===`);
for (const f of wired) console.log(f.replace(`${ROOT}/`, "").replaceAll("\\", "/"));