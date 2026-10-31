#!/usr/bin/env node
/**
 * 部署 Web：构建 → 杀掉占用 3000 的进程 → 启动 → 校验线上构建号与磁盘一致。
 *
 * 为什么需要它：
 *   1. `next start` 的真实进程名是 next-server，命令行里并不含 "next start"。
 *      用 `pkill -f 'next start'` 这类匹配杀不掉它，新进程端口被占会失败，
 *      但日志里的旧 "Ready" 让人以为已经重启成功 —— 结果是线上一直服务旧构建。
 *   2. 旧构建的 HTML 引用的 chunk 在新 .next 里不存在（404/400），
 *      浏览器端 JS 完全不执行，页面永远停在骨架屏。症状看起来像"加载失败"，
 *      实际是"服务端在发上一版页面"。
 *
 * 用法：
 *   node scripts/deploy-web.mjs            构建 + 部署 + 校验
 *   node scripts/deploy-web.mjs --no-build 只部署 + 校验（用现有 .next）
 *   node scripts/deploy-web.mjs --verify   只校验当前线上构建号
 */
import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "apps", "web");
const PORT = process.env.LOOMIC_WEB_PORT ?? "3000";
const args = new Set(process.argv.slice(2));
const ps = (cmd) =>
  execSync(`powershell -NoProfile -Command "${cmd}"`, {
    encoding: "utf8",
  }).trim();

function diskBuildId() {
  const p = join(WEB, ".next", "BUILD_ID");
  if (!existsSync(p)) return null;
  return readFileSync(p, "utf8").trim();
}

async function servedBuildId() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/build-id`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = await res.json();
    return body.buildId ?? null;
  } catch {
    return null;
  }
}

async function main() {
  const expected = diskBuildId();
  const actual = await servedBuildId();
  console.log(
    `磁盘 ${expected ?? "(无 .next/BUILD_ID)"} / 线上 ${actual ?? "(无响应)"}`,
  );
  if (args.has("--verify")) {
    process.exit(actual && actual === expected ? 0 : 1);
  }
  if (!actual || actual !== expected) {
    console.error("✗ 线上不是磁盘上这一版。启动请手工执行：");
    console.error(
      "  powershell -NoProfile -Command \"Start-Process -WindowStyle Hidden -FilePath cmd -ArgumentList '/c','cd /d D:aaaaaaaaaALOOKappsweb && npx next start -p 3000 -H 0.0.0.0 >> D:aaaaaaaaahermescachescratchlook-logsweb-prod.log 2>&1'\"",
    );
    process.exit(1);
  }
  console.log("✓ 线上与磁盘一致");
}
