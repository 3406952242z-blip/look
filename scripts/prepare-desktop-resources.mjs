// 把散落在仓库各处的运行时素材收拢成 electron-builder 能直接吃的目录：
//
//   apps/desktop/resources-staging/look/
//     runtime/    本地栈脚本 + embedded-postgres + postgrest.exe
//     web/        Next standalone 产物
//     server/     Fastify 后端（pnpm deploy 结果）
//     migrations/ 53 个 SQL 迁移
//
// 这个目录是纯产物，进 .gitignore；删掉重跑即可。
//
// Windows 上用 robocopy 复制（多线程，700M 只要十几秒），
// 没有 robocopy 的场合回落到 fs.cpSync。
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const STAGE = path.join(ROOT, "apps", "desktop", "resources-staging", "look");

const log = (...a) => console.log("[prepare]", ...a);

/** 复制目录。Windows 优先 robocopy（/MIR 镜像、/NFL /NDL 静音、/MT 多线程）。 */
function copyDir(from, to, label) {
  if (!existsSync(from)) throw new Error(`源目录不存在: ${from}（${label}）`);
  mkdirSync(path.dirname(to), { recursive: true });

  if (process.platform === "win32") {
    // robocopy 的返回码 0-7 都是成功，>=8 才是失败
    const r = spawnSync(
      "robocopy",
      [from, to, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS", "/MT:16"],
      { stdio: "ignore" },
    );
    if (r.status !== null && r.status < 8) {
      log(`${label}: OK`);
      return;
    }
    log(`${label}: robocopy 失败(${r.status})，回落到 cpSync`);
  }
  cpSync(from, to, { recursive: true, force: true });
  log(`${label}: OK (cpSync)`);
}

function copyFile(from, to) {
  if (!existsSync(from)) throw new Error(`源文件不存在: ${from}`);
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(from, to);
}

function sizeOf(dir) {
  let total = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else total += statSync(p).size;
    }
  };
  if (existsSync(dir)) walk(dir);
  return total;
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(0)}M`;

// ------------------------------------------------------------------ 0. 前置检查
const standalone = path.join(ROOT, "apps", "web", ".next-standalone", "standalone");
const deployServer = path.join(ROOT, ".deploy-server");
const migrations = path.join(ROOT, "supabase", "migrations");
const postgrest = path.join(ROOT, ".local-stack", "postgrest", "postgrest.exe");

for (const [p, label] of [
  [path.join(standalone, "apps", "web", "server.js"), "Next standalone 入口"],
  [deployServer, "server deploy"],
  [migrations, "迁移目录"],
  [postgrest, "postgrest.exe"],
  [path.join(ROOT, ".local-stack", "node_modules"), "本地栈 node_modules"],
]) {
  if (!existsSync(p)) {
    console.error(`[prepare] 缺少${label}: ${p}`);
    console.error("[prepare] 先跑 node scripts/build-desktop.mjs 和 pnpm --filter @loomic/server deploy --prod .deploy-server");
    process.exit(1);
  }
}

// ------------------------------------------------------------------ 1. 清空 staging
log("清空 staging…");
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });

// ------------------------------------------------------------------ 2. runtime 脚本
const runtimeDir = path.join(STAGE, "runtime");
mkdirSync(runtimeDir, { recursive: true });
const RUNTIME_SRC = path.join(ROOT, "apps", "desktop", "runtime");
for (const f of readdirSync(RUNTIME_SRC)) {
  if (!f.endsWith(".mjs") && !f.endsWith(".sql") && !f.endsWith(".control")) continue;
  copyFile(path.join(RUNTIME_SRC, f), path.join(runtimeDir, f));
}
log(`runtime 脚本: ${readdirSync(runtimeDir).length} 个`);

// ------------------------------------------------------------------ 3. Postgres 运行时
// start-local.mjs 用 require.resolve 找，所以 node_modules 必须跟脚本同级。
//
// 注意：必须整体复制 .local-stack/node_modules（npm 装的扁平结构），
// 不能从仓库根 node_modules 挑两个包 —— 那是 pnpm 的符号链接布局，
// 传递依赖（pg-types / pg-protocol / pgpass…）住在 .pnpm 里，挑包复制必缺依赖。
const rtNodeModules = path.join(runtimeDir, "node_modules");
copyDir(path.join(ROOT, ".local-stack", "node_modules"), rtNodeModules, "runtime/node_modules(npm 扁平)");

// ------------------------------------------------------------------ 4. PostgREST
copyFile(postgrest, path.join(runtimeDir, "postgrest", "postgrest.exe"));
log("postgrest.exe: OK");

// ------------------------------------------------------------------ 5. web（standalone）
// server.js 以自身目录为 cwd，靠 Node 向上找 node_modules，所以三者必须平级。
const webDir = path.join(STAGE, "web");
copyDir(path.join(standalone, "apps", "web"), webDir, "web(cwd)");
copyDir(path.join(standalone, "node_modules"), path.join(webDir, "node_modules"), "web/node_modules");
if (existsSync(path.join(standalone, "public"))) {
  copyDir(path.join(standalone, "public"), path.join(webDir, "public"), "web/public");
}
// static 必须落在 distDir 下，否则图片字体全 404
const staticSrc = path.join(ROOT, "apps", "web", ".next-standalone", "static");
if (existsSync(staticSrc) && !existsSync(path.join(webDir, ".next-standalone", "static"))) {
  copyDir(staticSrc, path.join(webDir, ".next-standalone", "static"), "web/static");
}

// ------------------------------------------------------------------ 6. server
copyDir(deployServer, path.join(STAGE, "server"), "server");

// server 的 TS 运行器：api-local.mjs 用 `--import tsx ./src/server.ts` 起后端，
// 所以 tsx 必须是 apps/server 的生产依赖（pnpm deploy --prod 才会带上它和
// get-tsconfig / esbuild / @esbuild/win32-x64 整棵依赖树）。
// 曾经踩过的坑：win-unpacked 躺在仓库目录里，Node 向上能找到仓库的 tsx，
// 于是本机测试全绿、装到 %LOCALAPPDATA%\Programs\Look 后必崩
// （「API 在 120 秒内没有就绪」）。别再用「手动复制 tsx 目录」绕，
// pnpm 的传递依赖在 .pnpm 里，复制单包必然缺依赖。



// ------------------------------------------------------------------ 7. 迁移
const migDir = path.join(STAGE, "migrations");
mkdirSync(migDir, { recursive: true });
let migCount = 0;
for (const f of readdirSync(migrations)) {
  if (!f.endsWith(".sql")) continue;
  copyFile(path.join(migrations, f), path.join(migDir, f));
  migCount++;
}
log(`迁移: ${migCount} 个`);

// ------------------------------------------------------------------ 8. 体积账
console.log("\n=== staging 体积 ===");
for (const part of ["runtime", "web", "server", "migrations"]) {
  console.log(`  ${part.padEnd(12)} ${mb(sizeOf(path.join(STAGE, part)))}`);
}
console.log(`  ${"合计".padEnd(12)} ${mb(sizeOf(STAGE))}`);
console.log(`\n输出目录: ${STAGE}`);