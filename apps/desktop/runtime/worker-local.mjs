// 启动生图/后台任务 worker。
//
// 没有这个进程，点「生成」只会把任务塞进 pgmq 队列，然后等 30 秒超时：
//   「图片生成服务排队超过 30 秒没有 worker 领取」
// 也就是说桌面版所有 AI 生图都会失败 —— 而这是产品的核心功能。
//
// worker 是独立进程（不挂在 API 里），所以必须单独拉起，与 API 共用 local-env。
import { spawn } from 'node:child_process';
import { buildLocalEnv, SERVER_DIR } from './local-env.mjs';

const env = buildLocalEnv();
env.WORKER_ID = env.WORKER_ID || 'desktop-1';

console.log('[worker-local] 生图 / 后台任务队列 → 本地栈');

const child = spawn(process.execPath, ['--import', 'tsx', './src/worker.ts'], {
  cwd: SERVER_DIR,
  env,
  stdio: 'inherit',
});

child.on('exit', (code) => {
  console.log(`[worker-local] 退出 code=${code}`);
  process.exit(code ?? 0);
});
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
