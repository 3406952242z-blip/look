#!/usr/bin/env node
/**
 * i18n 覆盖率审计。
 *
 * 这个产品的 i18n 是「用中文原文做 key」：t("最近项目") → EN_DICT 查不到就
 * **原样显示中文**，不报错、不告警、测试也不会红。所以覆盖率只能量，不能靠猜。
 *
 * 输出两个数（这是能对非技术读者说清的两个数）：
 *   1. 还没被 t() 包裹的中文字面量 —— 英文模式下必然显示中文
 *   2. t() 里用到但字典里没有的 key —— 以为翻译了，实际回退成中文
 *
 * 用法：
 *   node scripts/i18n-coverage.mjs              # 汇总 + 最差文件
 *   node scripts/i18n-coverage.mjs --verbose    # 列出每条未翻译字面量
 *   node scripts/i18n-coverage.mjs --json       # 机器可读
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve("apps/web/src");
const DICT = path.join(ROOT, "lib/i18n-dict.ts");
const CJK = /[\u4e00-\u9fff]/;
const VERBOSE = process.argv.includes("--verbose");
const AS_JSON = process.argv.includes("--json");

const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "__tests__"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(p, out);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !name.endsWith(".d.ts")) {
      out.push(p);
    }
  }
  return out;
}

/** 把 \uXXXX 解出来，否则转义写法的中文对审计不可见 */
function decodeEscapes(src) {
  return src.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

/** 解析字典里所有 key（带引号或不带引号两种写法） */
function dictKeys(src) {
  const keys = new Set();
  // 两种写法都要认：`"中文": "English"` 和 `中文: "English"`。
  // 后者是历史遗留（模块化之前的写法），只匹配 ASCII 标识符会把这些 key
  // 全部当成"不存在"，于是审计报出一堆假缺失——我第一次就是这么被骗的。
  const re = /^\s{2}(?:"((?:[^"\\]|\\.)*)"|([^\s:][^:]*?))\s*:/gm;
  for (const m of src.matchAll(re)) {
    const raw = m[1] ?? m[2];
    if (!raw) continue;
    const key = decodeEscapes(raw.replace(/\\"/g, '"')).trim();
    if (key) keys.add(key);
  }
  return keys;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const dictSrc = readFileSync(DICT, "utf8");
// 只取 EN_DICT 块，避免把反向表算进来
const enStart = dictSrc.indexOf("export const EN_DICT");
const enEnd = dictSrc.indexOf("\n};", enStart);
const enBlock = enStart >= 0 ? dictSrc.slice(enStart, enEnd > 0 ? enEnd : undefined) : "";
const known = dictKeys(enBlock);

const files = walk(ROOT).filter((f) => !f.includes(`${path.sep}lib${path.sep}i18n-dict`));

/** 每个文件：未包裹的字面量 + 用了但字典没有的 key */
const perFile = [];
const missingKeys = new Set();

for (const file of files) {
  const raw = readFileSync(file, "utf8");
  const src = decodeEscapes(stripComments(raw));
  const rel = path.relative(ROOT, file).split(path.sep).join("/");

  // 1) t("...") 的 key，检查字典有没有
  const wrapped = [];
  for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
    const key = m[1].replace(/\\"/g, '"');
    if (CJK.test(key)) {
      wrapped.push(key);
      if (!known.has(key)) missingKeys.add(key);
    }
  }

  // 2) 未被 t() 包裹的中文字面量
  const unwrapped = [];

  // JSX 文本节点：>中文<
  for (const m of src.matchAll(/>([^<>{}]*[\u4e00-\u9fff][^<>{}]*)</g)) {
    const text = m[1].trim();
    if (text && !/[{}]/.test(text)) unwrapped.push(text);
  }

  // 可见属性：placeholder="中文" 之类（已用 {t(...)} 的不再计入）
  const ATTRS = ["placeholder", "title", "aria-label", "alt", "label", "description"];
  for (const attr of ATTRS) {
    const re = new RegExp(`\\b${attr}="([^"{}]*[\\u4e00-\\u9fff][^"{}]*)"`, "g");
    for (const m of src.matchAll(re)) unwrapped.push(`${attr}="${m[1].trim()}"`);
  }

  // 字符串字面量里的中文（可能被直接渲染，也可能是数据，仅报告不判断）
  const stringLiterals = [];
  for (const m of src.matchAll(/"((?:[^"\\]|\\.)*[\u4e00-\u9fff](?:[^"\\]|\\.)*)"/g)) {
    const val = m[1];
    if (val.includes("${")) continue;
    // 已经在 t() 里的跳过
    if (wrapped.includes(val)) continue;
    stringLiterals.push(val);
  }

  if (unwrapped.length || missingKeys.size) {
    perFile.push({
      file: rel,
      unwrappedCount: unwrapped.length,
      wrappedCount: wrapped.length,
      unwrapped: [...new Set(unwrapped)],
      stringLiterals: [...new Set(stringLiterals)].slice(0, 200),
    });
  } else if (wrapped.length) {
    perFile.push({ file: rel, unwrappedCount: 0, wrappedCount: wrapped.length, unwrapped: [], stringLiterals: [] });
  }
}

perFile.sort((a, b) => b.unwrappedCount - a.unwrappedCount || b.stringLiterals.length - a.stringLiterals.length);

const totalUnwrapped = perFile.reduce((n, f) => n + f.unwrappedCount, 0);
const totalWrapped = perFile.reduce((n, f) => n + f.wrappedCount, 0);
const totalStringLiterals = perFile.reduce((n, f) => n + f.stringLiterals.length, 0);

if (AS_JSON) {
  console.log(
    JSON.stringify(
      {
        dictionaryEntries: known.size,
        filesScanned: files.length,
        unwrappedLiterals: totalUnwrapped,
        wrappedUsages: totalWrapped,
        missingKeys: [...missingKeys],
        perFile: perFile.filter((f) => f.unwrappedCount > 0 || f.stringLiterals.length > 0),
      },
      null,
      2,
    ),
  );
} else {
  console.log("─".repeat(64));
  console.log(`字典条目            ${known.size}`);
  console.log(`扫描文件            ${files.length}`);
  console.log(`已包裹 t() 调用     ${totalWrapped}`);
  console.log(`未包裹字面量        ${totalUnwrapped}   ← 英文模式下会显示中文`);
  console.log(`字符串里的中文      ${totalStringLiterals}   ← 可能是数据也可能是漏译`);
  console.log(`t() 用到但字典缺   ${missingKeys.size}   ← 以为翻了，其实回退`);
  console.log("─".repeat(64));

  if (missingKeys.size) {
    console.log("\n缺失的字典 key（最多 25 条）：");
    for (const k of [...missingKeys].slice(0, 25)) console.log(`  · ${k}`);
  }

  console.log("\n未包裹字面量最多的文件：");
  console.log(`${"文件".padEnd(46)} 未包裹 已包裹 字符串中文`);
  for (const f of perFile.slice(0, 20)) {
    console.log(
      `${f.file.padEnd(46).slice(0, 46)} ${String(f.unwrappedCount).padStart(6)} ${String(f.wrappedCount).padStart(6)} ${String(f.stringLiterals.length).padStart(10)}`,
    );
  }

  if (VERBOSE) {
    console.log("\n逐条明细：");
    for (const f of perFile) {
      if (!f.unwrappedCount) continue;
      console.log(`\n${f.file}`);
      for (const s of f.unwrapped.slice(0, 40)) console.log(`  - ${s.slice(0, 70)}`);
    }
  }
}

process.exit(missingKeys.size > 0 ? 1 : 0);