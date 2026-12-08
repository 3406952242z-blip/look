// Look 桌面端主进程（CommonJS）
//
// 职责：按依赖顺序拉起本地服务，等每一层真正就绪后再进下一层，最后开窗口。
//   Postgres → PostgREST + 网关 → Fastify API → Next → 窗口
//
// 为什么是 .cjs 而不是 .mjs：Electron 的 ESM 主进程支持在 Windows 上不稳，
// 实测 .mjs 形式下主进程代码根本不执行（进程活着但没有任何输出）。
// CJS 是 Electron 官方最稳的形式，这里用 CJS。
const { app, BrowserWindow, dialog, screen, shell } = require('electron');
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

// 两套目录布局：
//   开发   仓库根/         apps/desktop/runtime/     .local-stack-data/
//   打包   resources/look/ resources/look/runtime/   %APPDATA%/Look/data/
// __dirname = apps/desktop/src，退三层才是仓库根（src → desktop → apps → ALOOK）
const IS_PACKAGED = app.isPackaged;
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const ROOT = IS_PACKAGED ? path.join(process.resourcesPath, 'look') : REPO_ROOT;
const RUNTIME = IS_PACKAGED ? path.join(ROOT, 'runtime') : path.join(REPO_ROOT, 'apps', 'desktop', 'runtime');

// 安装目录通常不可写（Program Files），数据必须落在用户目录。
// 不能用 app.getPath('userData')：它取的是 package.json 的 name，
// 打包后会变成 %APPDATA%\@loomic\desktop 这种带 scope 的怪路径。
// 用户看得见的目录必须是 %APPDATA%\Look。
const DATA_DIR = IS_PACKAGED
  ? path.join(app.getPath('appData'), 'Look', 'data')
  : path.join(REPO_ROOT, '.local-stack-data');

const PORTS = { gateway: 54321, api: 3003, web: 3100 };

// GUI 进程的 stdout 在 Windows 上看不见，所有日志必须落盘，否则出问题只能猜。
const LOG_DIR = path.join(DATA_DIR, 'logs');
try { mkdirSync(LOG_DIR, { recursive: true }); } catch {}
const LOG_FILE = path.join(LOG_DIR, 'desktop.log');
function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}`;
  try { appendFileSync(LOG_FILE, line + '\n'); } catch {}
  // GUI 进程的 stdout 随时会断：从控制台启动后关掉控制台、被计划任务/IDE 拉起、
  // 父进程退出，都会让管道变成 EPIPE。EPIPE 是 stream 的异步 'error' 事件，
  // 外面包 try/catch 抓不到，会冒成 uncaughtException 弹
  // 「A JavaScript error occurred in the main process」的红叉框，
  // 用户第一反应就是「软件坏了」——日志写不出去不该是一个可见故障。
  if (process.stdout && process.stdout.writable) {
    try { console.log(line); } catch {}
  }
}

// 显式吞掉管道错误。放在模块顶层，早于任何可能写 stdout 的代码。
const PIPE_ERRORS = new Set(['EPIPE', 'ERR_STREAM_DESTROYED', 'ECONNRESET']);
for (const stream of [process.stdout, process.stderr]) {
  if (!stream || typeof stream.on !== 'function') continue;
  stream.on('error', (err) => {
    if (PIPE_ERRORS.has(err && err.code)) return;
    try { appendFileSync(LOG_FILE, `[stream:error] ${err && err.message}\n`); } catch {}
  });
}

// 最后一道网：任何未捕获异常都不要弹红叉框。
// 管道类错误直接忽略（已经记过日志了）；其他真错误落盘，窗口留着让用户能继续操作。
process.on('uncaughtException', (err) => {
  if (err && PIPE_ERRORS.has(err.code)) return;
  try { appendFileSync(LOG_FILE, `[uncaughtException] ${err && err.stack ? err.stack : err}\n`); } catch {}
});
process.on('unhandledRejection', (reason) => {
  const code = reason && reason.code;
  if (code && PIPE_ERRORS.has(code)) return;
  try { appendFileSync(LOG_FILE, `[unhandledRejection] ${reason && reason.stack ? reason.stack : reason}\n`); } catch {}
});

// 本地密钥由 start-local.mjs 首次运行时生成并持久化。
function loadLocalKeys() {
  const p = path.join(DATA_DIR, 'local-keys.json');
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

// 所有子进程共享的基础环境：告诉脚本去哪找数据、迁移、服务端
function baseEnv() {
  return {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    LOOK_ROOT: IS_PACKAGED ? ROOT : REPO_ROOT,
    LOOK_DATA_DIR: DATA_DIR,
    LOOK_MIGRATIONS_DIR: IS_PACKAGED
      ? path.join(ROOT, 'migrations')
      : path.join(REPO_ROOT, 'supabase', 'migrations'),
    LOOK_SERVER_DIR: IS_PACKAGED ? path.join(ROOT, 'server') : path.join(REPO_ROOT, 'apps', 'server'),
    // 开发时直接用仓库里的 .env.local（有你的真实 AI key）
    // 打包版没有这个文件，用用户在首次向导里填的配置
    LOOK_ENV_FILE: IS_PACKAGED
      ? path.join(DATA_DIR, 'env.local')
      : path.join(REPO_ROOT, '.env.local'),
  };
}

// ------------------------------------------------------------------ 子进程
function startService(name, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || ROOT,
    env: { ...baseEnv(), ...options.env },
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
  const script = path.join(RUNTIME, 'start-local.mjs');
  if (!existsSync(script)) throw new Error(`找不到本地栈脚本: ${script}`);
  log('[boot] 启动数据库/网关…');
  startService('stack', process.execPath, [script]);
  await waitPort(PORTS.gateway, 180000, '数据库/网关');
  log('[boot] 数据库/网关就绪');
}

async function bootApi() {
  const script = path.join(RUNTIME, 'api-local.mjs');
  if (!existsSync(script)) throw new Error(`找不到本地 API 脚本: ${script}`);
  log('[boot] 启动 API…');
  startService('api', process.execPath, [script]);
  await waitPort(PORTS.api, 120000, 'API');
  log('[boot] API 就绪');
}

// worker 是独立进程，没有端口可等，只能起来后看日志。缺了它生图永远排队超时。
function bootWorker() {
  const script = path.join(RUNTIME, 'worker-local.mjs');
  if (!existsSync(script)) {
    log('[warn] 找不到 worker 启动脚本，AI 生图将不可用');
    return;
  }
  log('[boot] 启动 worker…');
  startService('worker', process.execPath, [script]);
}

async function bootWeb() {
  const keys = loadLocalKeys();
  const webEnv = {
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PORTS.gateway}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${PORTS.web}`,
    LOOMIC_SERVER_PORT: String(PORTS.api),
    NEXT_PUBLIC_SERVER_BASE_URL: '',
  };

  if (IS_PACKAGED) {
    // 生产：跑 Next 的 standalone 产物，启动快、不编译
    const serverJs = path.join(ROOT, 'web', 'server.js');
    if (!existsSync(serverJs)) throw new Error(`找不到界面产物: ${serverJs}`);
    log('[boot] 启动界面（standalone）…');
    startService('web', process.execPath, [serverJs], {
      cwd: path.join(ROOT, 'web'),
      env: { ...webEnv, NODE_ENV: 'production', PORT: String(PORTS.web), HOSTNAME: '127.0.0.1' },
    });
    await waitPort(PORTS.web, 90000, '界面');
  } else {
    // 开发：next dev（首次编译慢，但改代码即时生效）
    const nextBin = path.join(REPO_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
    log('[boot] 启动界面（next dev）…');
    startService('web', process.execPath, [nextBin, 'dev', '-p', String(PORTS.web)], {
      cwd: path.join(REPO_ROOT, 'apps', 'web'),
      env: { ...webEnv, LOOK_DIST_DIR: '.next-desktop' },
    });
    await waitPort(PORTS.web, 240000, '界面');
  }
  log('[boot] 界面就绪');
}

// ------------------------------------------------------------------ 窗口
// 窗口尺寸：默认按屏幕可用区域的 92% 开，并记住上次调过的尺寸。
// 以前写死 1440×900 —— 在 1080p 笔电上（系统缩放 125%）等于半屏，
// 内容被挤在中间看起来又小又空，这就是「窗口尺寸不舒服」的来源。
function windowStatePath() {
  return path.join(DATA_DIR, 'window-state.json');
}

function readWindowState() {
  try {
    const raw = JSON.parse(readFileSync(windowStatePath(), 'utf8'));
    if (typeof raw.width === 'number' && typeof raw.height === 'number') return raw;
  } catch {
    /* 第一次启动没有这个文件 */
  }
  return null;
}

function saveWindowState(win) {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
  try {
    const { width, height } = win.getBounds();
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(windowStatePath(), JSON.stringify({ width, height }), 'utf8');
  } catch {
    /* 存不上不影响使用 */
  }
}

function createWindow(url) {
  // 目标体量对齐 ChatGPT 桌面版：一个"聊天/工作窗口"，不是铺满整块屏。
  // 四边各留 20px，所以窗口永远贴着可用区不留缝也不溢出；
  // 小屏（1366×768、1080p+125% 缩放）自动收到可用区以内，大屏封顶不拉满。
  const work = screen.getPrimaryDisplay().workAreaSize;
  const MARGIN = 20;
  const maxW = Math.max(work.width - MARGIN * 2, 800);
  const maxH = Math.max(work.height - MARGIN * 2, 600);
  const PREFERRED_W = 1240;
  const PREFERRED_H = 860;
  const saved = readWindowState();
  // 上次调过的尺寸优先，但屏幕变小了要收回来，不能开着窗口跑出屏幕外。
  const width = Math.min(saved?.width ?? PREFERRED_W, maxW);
  const height = Math.min(saved?.height ?? PREFERRED_H, maxH);
  // 最小值也不能大于可用区 —— ChatGPT 桌面版就栽在这上面（最小高度超过工作区，底部永远被裁）。
  const minWidth = Math.min(960, maxW);
  const minHeight = Math.min(640, maxH);
  log(`[窗口] 可用区 ${work.width}×${work.height} → 开 ${width}×${height} | 最小 ${minWidth}×${minHeight}`);

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth,
    minHeight,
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
  mainWindow.on('resize', () => saveWindowState(mainWindow));
  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  // 外链一律用系统浏览器打开 —— 但不是「什么都开」。
  // 画布里用的是通用白板库，它自带「Excalidraw 官网 / Discord / X」这类入口，
  // 用户只是点了一下画布区域就会弹出系统浏览器（反馈：「一点画布跳到浏览器新开了一个」）。
  // 这里只放行 http(s)，并把白板库的品牌/社交域名挡掉；本站地址留在窗口内。
  const EXTERNAL_BLOCKLIST = /(^|\/\/|@)([\w-]+\.)*(excalidraw\.com|discord\.(gg|com)|twitter\.com|x\.com)(\/|$)/i;
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    let parsed = null;
    try { parsed = new URL(target); } catch { return { action: 'deny' }; }
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const isLocal = ['127.0.0.1', 'localhost'].includes(parsed.hostname);
    if (!isHttp) return { action: 'deny' };
    if (isLocal) return { action: 'allow' };      // 本站开新窗口照旧
    if (EXTERNAL_BLOCKLIST.test(target)) return { action: 'deny' };
    shell.openExternal(target);
    return { action: 'deny' };
  });

  mainWindow.loadURL(url);
}

// ------------------------------------------------------------------ 更新检查
// 只查 GitHub Releases 的最新 tag，发现更新就弹一个「去下载」。
// 不做自动下载/自动安装：这是开源分发的软件，不该自己决定往别人机器里装什么
// （真要做全自动得上 electron-updater + 代码签名证书，那是后话）。
// 离线、仓库私有、被限流——全部静默略过，绝不阻塞启动、绝不弹错误框。
// fork 后请用 LOOK_UPDATE_REPO 覆盖：否则你打包出来的桌面端会去查原作者的
// release，把用户引到别人的下载页。
const REPO = process.env.LOOK_UPDATE_REPO || "3406952242z-blip/look";

function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function checkForUpdates() {
  if (!IS_PACKAGED) return;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { 'User-Agent': 'Look-Desktop', Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      log(`[update] 查询失败 HTTP ${res.status}（忽略）`);
      return;
    }
    const release = await res.json();
    const latest = release.tag_name;
    if (!latest || compareVersions(latest, app.getVersion()) <= 0) {
      log(`[update] 已是最新（${app.getVersion()}）`);
      return;
    }
    log(`[update] 发现新版本 ${latest}（当前 ${app.getVersion()}）`);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '有新版本',
      message: `Look ${latest} 已发布`,
      detail: `当前版本 ${app.getVersion()}。是否打开下载页面？`,
      buttons: ['去下载', '以后再说'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0 && release.html_url) shell.openExternal(release.html_url);
  } catch (err) {
    log(`[update] 检查失败（忽略）: ${String(err.message).split('\n')[0]}`);
  }
}

// ------------------------------------------------------------------ 退出清理
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('[stop] 开始关闭…');
  // 逆序：先停最外层
  for (const name of ['web', 'worker', 'api', 'stack']) {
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
  log(`=== Look 桌面端启动（${IS_PACKAGED ? '打包版' : '开发版'}）===`);
  log(`[paths] ROOT=${ROOT}`);
  log(`[paths] RUNTIME=${RUNTIME}`);
  log(`[paths] DATA=${DATA_DIR}`);
  try {
    await bootLocalStack();
    await bootApi();
    bootWorker();
    await bootWeb();
    createWindow(`http://127.0.0.1:${PORTS.web}/`);
    // 不 await：检查更新慢或失败都不该让界面晚出现一毫秒
    checkForUpdates();
  } catch (err) {
    log(`[fatal] ${err && err.message ? err.message : err}`);
    dialog.showErrorBox('Look 启动失败', String((err && err.message) || err));
    await shutdown();
    app.quit();
  }
});