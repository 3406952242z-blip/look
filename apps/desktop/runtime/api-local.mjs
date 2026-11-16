// 启动一个「连本地栈」的 Fastify 后端（默认 3003）。
//
// 为什么需要它：前端有两套数据通道
//   1. supabase-js 直连   → 已被本地网关接管
//   2. /api/* 走 Fastify   → 这个进程，默认还连着远程 Supabase
// 两套必须指向同一个库，否则前端拿到本地 session、后端去查远程库，就是 401。
//
// 不复制、不改动 .env.local：读它的内容到内存里，只覆盖 SUPABASE_* 和 PORT。
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 打包后 runtime/ 与 server/、web/ 平级，统一用环境变量注入，别猜路径
const ROOT = process.env.LOOK_ROOT || path.resolve(__dirname, '..', '..', '..');
const DATA_DIR = process.env.LOOK_DATA_DIR || path.join(ROOT, '.local-stack-data');
const KEYS = path.join(DATA_DIR, 'local-keys.json');
// 打包版没有 .env.local（那是有密钥的私人文件），改读桌面端生成的 env.json
const ENV_FILE = process.env.LOOK_ENV_FILE || path.join(ROOT, '.env.local');
const SERVER_DIR = process.env.LOOK_SERVER_DIR || path.join(ROOT, 'apps', 'server');
const PORT = process.env.LOOK_API_PORT || '3003';

if (!existsSync(KEYS)) {
  console.error(`[fatal] 找不到本地密钥: ${KEYS}`);
  process.exit(1);
}
// env 文件缺失不算致命：用户可能还没填任何 AI key，
// 基础功能（画布、项目、登录）不需要 key 也能用。
const hasEnvFile = existsSync(ENV_FILE);
if (!hasEnvFile) console.warn(`[warn] 未找到 ${ENV_FILE}，以空配置启动（AI 生成功能不可用）`);

const keys = JSON.parse(readFileSync(KEYS, 'utf8'));

// 极简 .env 解析：支持 KEY=VALUE、引号、# 注释
const env = { ...process.env };
for (const raw of (hasEnvFile ? readFileSync(ENV_FILE, 'utf8') : '').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 0) continue;
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, i).trim()] = v;
}

// 覆盖成指向本地栈
env.SUPABASE_URL = 'http://127.0.0.1:54321';
env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
env.SUPABASE_ANON_KEY = keys.NEXT_PUBLIC_SUPABASE_ANON_KEY;
env.SUPABASE_SERVICE_ROLE_KEY = keys.SERVICE_KEY;
env.SUPABASE_SERVICE_KEY = keys.SERVICE_KEY;
env.PORT = PORT;
env.LOOMIC_SERVER_PORT = PORT;
// 本地不扣积分、不发邮件
env.LOOMIC_UNLIMITED_CREDITS = 'true';

console.log(`[api-local] 后端 :${PORT} → 本地栈 :54321（数据不再出本机）`);

const child = spawn(
  process.execPath,
  ['--import', 'tsx', './src/server.ts'],
  { cwd: SERVER_DIR, env, stdio: 'inherit' },
);

child.on('exit', (code) => {
  console.log(`[api-local] 退出 code=${code}`);
  process.exit(code ?? 0);
});
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));