// 启动一个「连本地栈」的 Fastify 后端（默认 3003）。
//
// 为什么需要它：前端有两套数据通道
//   1. supabase-js 直连   → 已被本地网关接管
//   2. /api/* 走 Fastify   → 这个进程，默认还连着远程 Supabase
// 两套必须指向同一个库，否则前端拿到本地 session、后端去查远程库，就是 401。
//
// 环境装配统一走 local-env.mjs —— worker 进程用的是同一份，别再各写一遍。
import { spawn } from 'node:child_process';
import { buildLocalEnv, SERVER_DIR } from './local-env.mjs';

const PORT = process.env.LOOK_API_PORT || '3003';
const env = buildLocalEnv({ port: PORT });

console.log(`[api-local] 后端 :${PORT} → 本地栈（数据不出本机）`);

const child = spawn(process.execPath, ['--import', 'tsx', './src/server.ts'], {
  cwd: SERVER_DIR,
  env,
  stdio: 'inherit',
});

// worker 必须和 server 同起：它消费 background_jobs（生图／生视频）。
// 少了它，任务永远停在 queued，前端只会一直转圈直到超时。
const worker = spawn(process.execPath, ['--import', 'tsx', './src/worker.ts'], {
  cwd: SERVER_DIR,
  env,
  stdio: 'inherit',
});

worker.on('exit', (code) => {
  console.error(`[api-local] worker 退出 code=${code}`);
});

child.on('exit', (code) => {
  console.log(`[api-local] 退出 code=${code}`);
  process.exit(code ?? 0);
});
process.on('SIGINT', () => {
  child.kill('SIGINT');
  worker.kill('SIGINT');
});
process.on('SIGTERM', () => {
  child.kill('SIGTERM');
  worker.kill('SIGTERM');
});
