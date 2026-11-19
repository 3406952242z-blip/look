// 找出 JSX 里裸写的中文（没走 t()），这才是"界面上切英文后还剩中文"的真来源
// 用法: node .scratch/scan-jsx-zh.mjs
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SRC = "apps/web/src";
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      walk(p);
    } else if (name.endsWith(".tsx") && !/\.test\./.test(name)) {
      files.push(p);
    }
  }
})(SRC);

const CJK = /[\u4e00-\u9fa5]/;
// 整行纯中文：只允许中文、中英标点、数字、空格
const PURE_ZH_LINE = /^[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef0-9a-zA-Z\s·、，。：；！？（）「」…—－]+$/;
const hits = new Map(); // text -> Set(files)

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const lines = src.split("\n");
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    // 跳过注释行
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;

    const add = (text) => {
      if (!CJK.test(text)) return;
      if (!hits.has(text)) hits.set(text, new Set());
      hits.get(text).add(`${file.replace(/^apps\/web\/src\//, "")}:${idx + 1}`);
    };
    // 规则 1：同一行里的 JSX 文本节点
    for (const m of line.matchAll(/>\s*([^<>{}"'`\n]*[\u4e00-\u9fa5][^<>{}"'`\n]*?)\s*</g)) {
      const text = m[1].trim();
      if (text.length <= 60) add(text);
    }

    // 规则 2：整行纯中文 —— 多行 JSX 文本的常见写法（<Button>\n  筛选\n</Button>）。
    // 刻意保守：整行只能有中文/标点，不含任何 JS 语法字符。试过跨行正则，
    // 会把 => 、比较运算符和注释里的中文全匹配进来，假阳性爆炸。
    if (
      trimmed.length <= 60 &&
      CJK.test(trimmed) &&
      PURE_ZH_LINE.test(trimmed) &&
      !line.includes("//") &&
      !trimmed.endsWith(";") &&
      !trimmed.endsWith(",")
    ) {
      add(trimmed);
    }
    // 属性值里裸中文：placeholder="中文" / title="中文" / aria-label="中文"
    for (const m of line.matchAll(/(?:placeholder|title|aria-label|alt|label)\s*=\s*"([^"]*[\u4e00-\u9fa5][^"]*)"/g)) {
      const text = m[1].trim();
      if (text.length <= 60) add(text);
    }
  });
}

const list = [...hits.entries()]
  .map(([text, where]) => ({ text, where: [...where] }))
  .sort((a, b) => b.where.length - a.where.length || a.text.localeCompare(b.text));

writeFileSync(".scratch/raw-jsx-zh.json", JSON.stringify(list, null, 2), "utf8");
console.log(`裸写中文的独立文案: ${list.length}`);
console.log(`总出现处数: ${list.reduce((n, x) => n + x.where.length, 0)}`);
console.log("\nTop 25:");
for (const item of list.slice(0, 25)) {
  console.log(`  ${String(item.where.length).padStart(2)} 处  ${item.text.slice(0, 36)}`);
}