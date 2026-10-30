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
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "apps", "web");
const PORT = process.env.LOOMIC_WEB_PORT ?? "3000";
const args = new Set(process.argv.slice(2));
const ps = (cmd) => execSync(`powershell -NoProfile -Command "${cmd}"`, { encoding: "utf8" }).trim();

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

function killPortOwner() {
  // 按端口找属主，不靠进程名/命令行匹配 —— 那正是上次没杀掉 next-server 的原因。
  const pids = ps(
    `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess }`,
  );
  const list = pids.split(/\s+/).filter(Boolean);
  for (const pid of list) {
    console.log(`  结束占用 ${PORT} 的进程 pid=${pid}`);
    ps(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
  }
  return list.length;
}

async function waitServing(expected, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await servedBuildId();
    if (last === expected) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.error(`  ✗ 线上构建号 ${last ?? "(无响应)"} ≠ 磁盘 ${expected}`);
  return false;
}

async function main() {
  const expected = diskBuildId();

  if (args.has("--verify")) {
    const actual = await servedBuildId();
    console.log(`磁盘 ${expected} / 线上 ${actual}`);
    process.exit(actual && actual === expected ? 0 : 1);
  }

  if (!args.has("--no-build")) {
    console.log("[1/4] 构建");
    execSync("pnpm --filter @loomic/web build", { cwd: ROOT, stdio: "inherit" });
  }

  const expectedAfterBuild = diskBuildId();
  if (!expectedAfterBuild) {
    console.error("✗ 没有 .next/BUILD_ID，构建没成功");
    process.exit(1);
  }

  console.log(`[2/4] 结束旧进程（构建号 ${expectedAfterBuild}）`);
  killPortOwner();
  await new Promise((r) => setTimeout(r, 3000));

  console.log("[3/4] 启动");
  const logFile = process.env.LOOMIC_WEB_LOG ?? join(ROOT, "..", "..", "hermes", "cache", "scratch", "look-logs", "web-prod.log");
  const child = spawn("cmd", ["/c", `npx next start -p ${PORT} -H 0.0.0.0 >> "${logFile}" 2>&1`], {
    cwd: WEB,
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  console.log("[4/4] 校验线上构建号");
  const ok = await waitServing(expectedAfterBuild);
  if (!ok) {
    console.error("✗ 部署未生效：线上仍在服务别的构建（看日志里的端口占用）");
    process.exit(1);
  }
  console.log(`✓ 已上线 ${expectedAfterBuild}`);
}

await main();