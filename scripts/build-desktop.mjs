// 构建「桌面安装包用」的前端产物
//
// 和普通 build 的区别：
//   1. 开 output:'standalone' —— 产出自带依赖的最小目录（890MB → 约 150MB）
//   2. NEXT_PUBLIC_* 全部指向本地栈 —— 因为这些值在构建时固化进 bundle，
//      用云端地址构建出来的包装到别人机器上会去连一个不存在的 Supabase
//   3. 补 public/ 和 static/ —— Next 的 standalone 不会自动带上这两样，
//      漏了的表现是页面能开但所有图片、字体 404
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP_WEB = path.join(ROOT, 'apps', 'web');
const DIST = '.next-standalone';
// anon key 必须用「打包版固定 secret」现签，不能用开发机上随机 secret 签出来的 key：
// 那个 key 固化进 bundle 后，到了别人机器上跟本地生成的 secret 对不上，全是 401。
const CONSTANTS = path.join(ROOT, 'apps', 'desktop', 'runtime', 'local-constants.json');
if (!existsSync(CONSTANTS)) {
  console.error(`[fatal] 找不到 ${CONSTANTS}`);
  process.exit(1);
}
const FIXED_SECRET = JSON.parse(readFileSync(CONSTANTS, 'utf8')).jwtSecret;

// 内联签 JWT，跟 gateway.mjs 的 mintJwt 逐字一致。
// 不要用 await import(gateway.mjs)：那个模块顶层会签 key、读 env，动态导入静默失败过。
function mintJwt(role, secret) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ role, iss: 'look-local', iat: now, exp: now + 60 * 60 * 24 * 365 });
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
const ANON_KEY = mintJwt('anon', FIXED_SECRET);

const env = {
  ...process.env,
  LOOK_STANDALONE: '1',
  LOOK_DIST_DIR: DIST,
  // 构建时固化：安装包内固定连本机网关
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
  NEXT_PUBLIC_SERVER_BASE_URL: '',
  NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3100',
  // 全离线安装版标记：前端据此跳过登录/注册，启动即登录。
  // 云端部署不设这个变量，登录流程完全不变。
  NEXT_PUBLIC_LOOK_LOCAL: '1',
  LOOMIC_SERVER_PORT: '3003',
  NEXT_TELEMETRY_DISABLED: '1',
};

console.log('[build] next build (standalone)…');
const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const r = spawnSync(process.execPath, [nextBin, 'build'], {
  cwd: APP_WEB,
  env,
  // stdin 必须是 ignore：在 git-bash 后台跑时继承来的 stdin 不是 tty，
  // Next 会直接报 "stdin is not a tty" 然后退出。
  stdio: ['ignore', 'inherit', 'inherit'],
});

if (r.status !== 0) {
  console.error(`[fatal] next build 失败 code=${r.status}`);
  process.exit(r.status ?? 1);
}

// standalone 目录里缺 public 和 static，必须手动补
const standalone = path.join(APP_WEB, DIST, 'standalone');
if (!existsSync(standalone)) {
  console.error(`[fatal] 没产出 ${standalone}，确认 LOOK_STANDALONE 是否生效`);
  process.exit(1);
}

const publicDir = path.join(APP_WEB, 'public');
if (existsSync(publicDir)) {
  // server.js 里 process.chdir(__dirname)，__dirname = standalone/apps/web/
  // Next 从 cwd/public 找静态文件，所以 public 必须落在 apps/web/ 下。
  // 曾拷到 standalone/public —— 目录看得见、文件也在，就是整站 404。
  const webPublic = path.join(standalone, 'apps', 'web', 'public');
  cpSync(publicDir, webPublic, { recursive: true });
  console.log('[build] 已复制 public/ → apps/web/public');
}

const staticDir = path.join(APP_WEB, DIST, 'static');
if (existsSync(staticDir)) {
  cpSync(staticDir, path.join(standalone, DIST, 'static'), { recursive: true });
  console.log(`[build] 已复制 ${DIST}/static/`);
}

// 体积报告
function du(p) {
  if (!existsSync(p)) return 0;
  let total = 0;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else {
        try { total += statSync(full).size; } catch {}
      }
    }
  };
  walk(p);
  return total;
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}M`;
console.log(`\n=== 构建完成 ===`);
console.log(`  standalone 目录: ${standalone}`);
console.log(`  体积: ${mb(du(standalone))}`);

// --package：接着收拢运行时资源并打包安装程序，一条命令出安装包。
// 这里原先是「下一步: node scripts/build-desktop.mjs --package」，
// 但脚本根本没有 --package 分支——照着敲的人会以为打包完成了，
// 实际上 dist-desktop/ 里还是上一次的旧包。
if (process.argv.includes('--package')) {
  console.log('\n=== 收拢运行时资源 ===');
  const prep = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'prepare-desktop-resources.mjs')],
    { stdio: 'inherit', cwd: ROOT },
  );
  if (prep.status !== 0) process.exit(prep.status ?? 1);

  console.log('\n=== 打包安装程序 ===');
  const pack = spawnSync(
    'pnpm',
    ['--filter', '@loomic/desktop', 'exec', 'electron-builder', '--win', '--x64'],
    { stdio: 'inherit', cwd: ROOT, shell: true },
  );
  if (pack.status !== 0) process.exit(pack.status ?? 1);

  console.log('\n=== 安装包已生成：dist-desktop/ ===');
} else {
  console.log(`\n下一步（出安装包）: node scripts/build-desktop.mjs --package`);
}