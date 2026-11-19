// 扫出所有 t("中文") / tTemplate('中文') 里、字典中没有的 key
// 用法: node .scratch/scan-i18n.mjs
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SRC = "apps/web/src";
const DICT = "apps/web/src/lib/i18n-dict.ts";

// 字典里实际存在的 key（有两种写法：带引号和不带引号的合法标识符）
const dictSrc = readFileSync(DICT, "utf8");
const dictKeys = new Set();
// 带引号的 key 可以含冒号（"品牌套件: 无"），裸标识符 key 不含冒号 ——
// 之前用 [^"\n:]+? 一锅端，会把 "品牌套件: 无" 截成 "品牌套件"，
// 于是误判成"字典里没有"，重复插一条进去（TS1117 挡下来了）。
// 两种写法都要认：带引号的 key（可含冒号），以及中文裸标识符 key（如 `关闭: "Close"`）。
// 第二分支不能用 [A-Za-z_$] 开头 —— 字典里大量 key 是中文且不带引号。
for (const m of dictSrc.matchAll(/^\s*(?:"([^"\n]+)"|([^\s:"#][^:\n]*?))\s*:\s*["`]/gm)) {
  dictKeys.add((m[1] ?? m[2]).trim());
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      walk(p);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) {
      files.push(p);
    }
  }
})(SRC);

// 只认含中文的字符串字面量，且出现在 t(...) / tTemplate(...) 里
const CJK = /[\u4e00-\u9fa5]/;
const CALLS = [
  /\bt\(\s*["'`]([^"'`\\]*(?:\\.[^"'`\\]*)*)["'`]\s*\)/g,
  /\btTemplate\(\s*["'`]([^"'`\\]*(?:\\.[^"'`\\]*)*)["'`]/g,
];

const missing = new Map(); // key -> [files]
let total = 0;
for (const file of files) {
  const src = readFileSync(file, "utf8");
  for (const re of CALLS) {
    re.lastIndex = 0;
    for (const m of src.matchAll(re)) {
      const key = m[1];
      if (!CJK.test(key)) continue;
      // tTemplate 的调用方直接传"已插好值"的成品串（如 `已导入 ${n} 个模板`），
      // 由 TEMPLATE_PATTERNS 的正则反推数字再查 {n} 键 —— 不是缺翻译，跳过。
      if (key.includes("${")) continue;
      total += 1;
      if (dictKeys.has(key)) continue;
      if (!missing.has(key)) missing.set(key, new Set());
      missing.get(key).add(file.replace(/^apps\/web\/src\//, ""));
    }
  }
}

const list = [...missing.entries()]
  .map(([key, fs]) => ({ key, files: [...fs] }))
  .sort((a, b) => b.files.length - a.files.length || a.key.localeCompare(b.key));

writeFileSync(".scratch/missing-i18n.json", JSON.stringify(list, null, 2), "utf8");

console.log(`字典条数: ${dictKeys.size}`);
console.log(`t()/tTemplate() 含中文的调用: ${total}`);
console.log(`去重后唯一文案: ${new Set(list.map((x) => x.key)).size}`);
console.log(`字典里缺失: ${list.length}`);
console.log(`\nTop 20 高频缺失:`);
for (const item of list.slice(0, 20)) {
  console.log(`  ${String(item.files.length).padStart(2)} 处  ${item.key.slice(0, 40)}`);
}