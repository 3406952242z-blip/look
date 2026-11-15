// Look 桌面端主进程（CommonJS）
//
// 职责：按依赖顺序拉起本地服务，等每一层真正就绪后再进下一层，最后开窗口。
//   Postgres → PostgREST + 网关 → Fastify API → Next → 窗口
//
// 为什么是 .cjs 而不是 .mjs：Electron 的 ESM 主进程支持在 Windows 上不稳，
// 实测 .mjs 形式下主进程代码根本不执行（进程活着但没有任何输出）。
// CJS 是 Electron 官方最稳的形式，这里用 CJS。
const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

// 开发时指向仓库根；打包后指向 resources/look
const IS_PACKAGED = app.isPackaged;
// __dirname = apps/desktop/src，要退三层才是仓库根（src → desktop → apps → ALOOK）
const ROOT = IS_PACKAGED ? path.join(process.resourcesPath, 'look') : path.resolve(__dirname, '..', '..', '..');

const PORTS = { gateway: 54321, api: 3003, web: 3100 };

// GUI 进程的 stdout 在 Windows 上看不见，所有日志必须落盘，否则出问题只能猜。
const LOG_DIR = path.join(ROOT, '.local-stack-data', 'logs');
try { mkdirSync(LOG_DIR, { recursive: true }); } catch {}
const LOG_FILE = path.join(LOG_DIR, 'desktop.log');
function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}`;
  try { appendFileSync(LOG_FILE, line + '\n'); } catch {}
  try { console.log(line); } catch {}
}

// 本地密钥由 start-local.mjs 首次运行时生成并持久化。
function loadLocalKeys() {
  const p = path.join(ROOT, '.local-stack-data', 'local-keys.json');
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

const children = [];
let mainWindow = null;
let shuttingDown = false;

// ------------------------------------------------------------------ 端口探测
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPort(port, timeoutMs = 90000, label = '') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shuttingDown) throw new Error('正在退出');
    try {
      // 只要 TCP 能连上就算就绪；HTTP 状态无所谓（PostgREST 根路径可能 404）
      await fetch(`http://127.0.0.1:${port}/`, { method: 'HEAD' });
      return true;
    } catch {
      // 连不上就继续等
    }
    await sleep(300);
  }
  throw new Error(`${label || port} 在 ${Math.round(timeoutMs / 1000)} 秒内没有就绪`);
}

// ------------------------------------------------------------------ 子进程
function startService(name, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || ROOT,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.push({ name, child, pid: child.pid });
  log(`[${name}] 已启动 pid=${child.pid}`);

  const forward = (stream) => {
    stream.on('data', (d) => {
      const text = String(d).trimEnd();
      if (!text) return;
      // PG 的 LOG 噪音很多，正常运行时只留关键行
      if (name === 'stack' && /LOG:|checkpoint|redo/i.test(text)) return;
      log(`[${name}] ${text}`);
    });
  };
  forward(child.stdout);
  forward(child.stderr);

  child.on('exit', (code) => {
    if (shuttingDown) return;
    log(`[${name}] 意外退出 code=${code}`);
    if (name === 'stack' || name === 'web') {
      dialog.showErrorBox('本地服务异常', `${name} 已退出（code=${code}）。\n请重启 Look，若反复出现请查看日志：\n${LOG_FILE}`);
    }
  });
  child.on('error', (e) => log(`[${name}] 启动失败: ${e.message}`));
  return child;
}

// ------------------------------------------------------------------ 启动序列
async function bootLocalStack() {
  const script = path.join(ROOT, '.local-stack', 'start-local.mjs');
  if (!existsSync(script)) throw new Error(`找不到本地栈脚本: ${script}`);
  log('[boot] 启动数据库/网关…');
  startService('stack', process.execPath, [script], { env: { ELECTRON_RUN_AS_NODE: '1' } });
  await waitPort(PORTS.gateway, 120000, '数据库/网关');
  log('[boot] 数据库/网关就绪');
}

async function bootApi() {
  const script = path.join(ROOT, '.local-stack', 'api-local.mjs');
  if (!existsSync(script)) throw new Error(`找不到本地 API 脚本: ${script}`);
  log('[boot] 启动 API…');
  startService('api', process.execPath, [script], { env: { ELECTRON_RUN_AS_NODE: '1' } });
  await waitPort(PORTS.api, 90000, 'API');
  log('[boot] API 就绪');
}

async function bootWeb() {
  const appWeb = path.join(ROOT, 'apps', 'web');
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  const keys = loadLocalKeys();
  log('[boot] 启动界面…');
  startService('web', process.execPath, [nextBin, 'dev', '-p', String(PORTS.web)], {
    cwd: appWeb,
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      LOOK_DIST_DIR: '.next-desktop',
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PORTS.gateway}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
      NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${PORTS.web}`,
      LOOMIC_SERVER_PORT: String(PORTS.api),
      NEXT_PUBLIC_SERVER_BASE_URL: '',
    },
  });
  await waitPort(PORTS.web, 180000, '界面');
  log('[boot] 界面就绪');
}

// ------------------------------------------------------------------ 窗口
function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Look',
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  // 外链一律用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: 'deny' };
  });

  mainWindow.loadURL(url);
}

// ------------------------------------------------------------------ 退出清理
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('[stop] 开始关闭…');
  // 逆序：先停最外层
  for (const name of ['web', 'api', 'stack']) {
    const entry = children.find((c) => c.name === name);
    if (!entry || entry.child.killed) continue;
    try {
      // Windows 上直接 kill 抓不到孙进程（postgres 是 stack 的孙进程），必须杀整棵树
      spawn('taskkill', ['/pid', String(entry.pid), '/T', '/F'], { windowsHide: true });
    } catch {}
    await sleep(400);
  }
  await sleep(600);
  log('[stop] 已全部停止');
}

app.on('window-all-closed', async () => {
  await shutdown();
  app.quit();
});

app.on('before-quit', (e) => {
  if (!shuttingDown) {
    e.preventDefault();
    shutdown().then(() => app.quit());
  }
});

// ------------------------------------------------------------------ 入口
app.whenReady().then(async () => {
  log('=== Look 桌面端启动 ===');
  try {
    await bootLocalStack();
    await bootApi();
    await bootWeb();
    createWindow(`http://127.0.0.1:${PORTS.web}/`);
  } catch (err) {
    log(`[fatal] ${err && err.message ? err.message : err}`);
    dialog.showErrorBox('Look 启动失败', String((err && err.message) || err));
    await shutdown();
    app.quit();
  }
});