// 本地栈编排：一条命令把「数据库 + 数据接口 + 网关」全拉起来
//
// 首次运行会建库并跑完 53 个迁移；之后只启动服务。
// 所有状态都落在 .local-stack-data/ 里，删掉这个目录即回到全新状态。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import EmbeddedPostgres from 'embedded-postgres';
import { createGateway, CONFIG as GW, mintJwt } from './gateway.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 数据目录在项目根下（与 .local-stack 同级），不是放在 .local-stack 里面
// 打包后安装目录通常不可写，数据目录必须能重定向到用户目录。
// LOOK_DATA_DIR 由桌面端主进程传入（%APPDATA%/Look/data）。
const DATA_DIR = process.env.LOOK_DATA_DIR || path.join(__dirname, '..', '.local-stack-data');
// 用 require.resolve 找 PG 二进制，而不是猜相对路径：
// 开发时它在仓库根 node_modules，打包后在 runtime/node_modules，两种都要能命中。
const require_ = createRequire(import.meta.url);
// 该包的 exports 只暴露 ./dist/index.js，解析 package.json 会被 PATH_NOT_EXPORTED 拒掉，
// 所以解析入口文件再退两级拿包根。
const PG_PKG_DIR = path.resolve(path.dirname(require_.resolve('@embedded-postgres/windows-x64')), '..');
const PG_BIN = path.join(PG_PKG_DIR, 'native', 'bin');
// 迁移目录：开发时在仓库根，打包后随 resources 一起走
const MIG_DIR = process.env.LOOK_MIGRATIONS_DIR || path.join(__dirname, '..', 'supabase', 'migrations');
const MARKER = path.join(DATA_DIR, '.initialized');

mkdirSync(DATA_DIR, { recursive: true });

// ---------------------------------------------------------------- 持久化配置
// JWT secret 必须稳定：换了 secret，前端 localStorage 里的 session 全部失效
const CONF_FILE = path.join(DATA_DIR, 'local-config.json');
let conf;
if (existsSync(CONF_FILE)) {
  conf = JSON.parse(readFileSync(CONF_FILE, 'utf8'));
} else {
  conf = {
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    localUserId: '00000000-0000-4000-8000-000000000001',
    localUserEmail: 'local@look.local',
    dbPassword: crypto.randomBytes(16).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  writeFileSync(CONF_FILE, JSON.stringify(conf, null, 2));
  console.log('[init] 已生成本地密钥与用户身份');
}
// ---------------------------------------------------------------- JWT secret
// 每台机器一份随机 secret，存在 local-config.json 里（crypto.randomBytes(32)）。
// 曾经为了「构建时把 anon key 固化进前端」而写死过一份常量并提交进仓库 —— 那等于
// 把签名密钥公开发布，任何人都能签出 service_role token。现在不需要了：
// 网关转发 /rest/v1 时一律用本机 secret 现签并覆盖客户端凭据（见 gateway.mjs proxyRest），
// 前端 bundle 里那个 key 只是一个占位符，永远不会被上游校验。
const JWT_SECRET = process.env.LOOK_JWT_SECRET || conf.jwtSecret;

// 前端 + 本地 API 的连接凭据。用 JWT_SECRET 现签，不写死、不继承云端 key。
const KEYS_FILE = path.join(DATA_DIR, 'local-keys.json');
// 老安装里这份 key 可能是用旧 secret 签的，secret 变过就必须重签，否则上游 401。
function keysMatchSecret() {
  try {
    const parts = String(JSON.parse(readFileSync(KEYS_FILE, 'utf8')).SERVICE_KEY || '').split('.');
    if (parts.length !== 3) return false;
    const expect = crypto.createHmac('sha256', JWT_SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
    return expect === parts[2];
  } catch {
    return false;
  }
}
if (!existsSync(KEYS_FILE) || !keysMatchSecret()) {
  writeFileSync(
    KEYS_FILE,
    JSON.stringify(
      {
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${GW.gatewayPort}`,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: mintJwt('anon', JWT_SECRET),
        SERVICE_KEY: mintJwt('service_role', JWT_SECRET),
      },
      null,
      2,
    ),
  );
  console.log('[init] 已生成前端连接密钥（local-keys.json）');
}

const DB_NAME = 'look_local';

// ---------------------------------------------------------------- 数据库
const pg = new EmbeddedPostgres({
  // PGDATA 必须是独立子目录：initdb 要求目标目录为空，
  // 而 DATA_DIR 里还要放 logs/、local-keys.json、storage/，直接当 PGDATA 会报
  // "directory exists but is not empty"。
  // 老布局（PGDATA 平铺在 DATA_DIR）保留兼容，避免已有数据被当成新集群重新初始化。
  databaseDir: existsSync(path.join(DATA_DIR, 'PG_VERSION'))
    ? DATA_DIR
    : path.join(DATA_DIR, 'pg'),

  // 必须钉死 locale：不传的话 initdb 会继承系统 locale，
  // 中文 Windows 会建出 collate=Chinese (Simplified)_China.936 的库 ——
  // 于是每个人的库排序规则都不一样，某些 locale 组合下 initdb 还会直接失败
  // （"could not find suitable text search configuration"）。
  // 固定 C + UTF8 换来的是所有人装出来一模一样的库。
  initdbFlags: ['--locale=C', '--lc-collate=C', '--lc-ctype=C', '--encoding=UTF8'],
  user: 'postgres',
  password: conf.dbPassword,
  port: GW.dbPort,
  persistent: true,
  autoRehydrateSymlinks: true,
});

async function startDatabase() {
  try {
    await pg.start();
  } catch {
    await pg.initialise();
    await pg.start();
  }

  // ---- pgmq：云端有真扩展，本地没有 ----
  // 20260325200000_background_jobs.sql 里是 CREATE EXTENSION IF NOT EXISTS pgmq，
  // 本地 PG 的 share/extension 里没有 pgmq 就必然失败，连带 10 个依赖
  // background_jobs 的迁移全挂。只在【全新安装】时暴露，日常开发看不出来。
  //
  // 做法：把纯 SQL 的 shim 注册成真 extension。安装目录（用户级安装）可写，
  // 万一是只读目录（装到 Program Files），退回「建 schema + 跳过 CREATE EXTENSION」。
  let pgmqReady = false;
  const shareExt = path.join(PG_PKG_DIR, 'native', 'share', 'extension');
  try {
    if (existsSync(shareExt)) {
      for (const f of ['pgmq.control', 'pgmq--1.5.0.sql']) {
        const src = path.join(__dirname, f);
        if (existsSync(src)) copyFileSync(src, path.join(shareExt, f));
      }
      pgmqReady = true;
    }
  } catch (e) {
    console.log(`[db] pgmq 扩展注册失败（改用 schema 模式）: ${String(e.message).split('\n')[0]}`);
  }

  await pg.createDatabase(DB_NAME).catch(() => {});

  const c = pg.getPgClient(DB_NAME);
  await c.connect();
  try {
    // ---- schema 台账：按文件名追平，不再「跑一次就永远不跑」 ----
    // 旧实现只认 DATA_DIR/.initialized 一个标记文件。发布 0.2.0 时加了第 54 个迁移，
    // 老用户的标记还在 → 新迁移永不执行 → 表结构和代码对不上，第一次更新就炸数据。
    // 现在每次启动都读台账，只跑没登记过的文件；失败的留给下次启动重试。
    // 台账放在独立 schema（PostgREST 只暴露 public/storage），REST 侧看不到。
    await c.query('CREATE SCHEMA IF NOT EXISTS look_meta');
    await c.query(
      `CREATE TABLE IF NOT EXISTS look_meta.schema_migrations (
         filename text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );

    const files = readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).sort();
    const done = new Set(
      (await c.query('SELECT filename FROM look_meta.schema_migrations')).rows.map((r) => r.filename),
    );

    // 老安装（有 .initialized、没有台账）：把当前这批文件直接登记为已执行。
    // 它们当年确实跑过；不补登的话升级时会把整套重建一遍，撞一屏 already exists。
    if (done.size === 0 && existsSync(MARKER)) {
      for (const f of files) {
        await c.query(
          'INSERT INTO look_meta.schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING',
          [f],
        );
        done.add(f);
      }
      console.log(`[db] 旧安装：登记 ${files.length} 个迁移为已执行`);
    }

    const fresh = done.size === 0;
    if (fresh) {
      console.log('[db] 首次启动，安装 schema…');
      await c.query(readFileSync(path.join(__dirname, 'supabase-compat.sql'), 'utf8'));

      if (!pgmqReady) {
        // 兜底：直接建 pgmq schema + 6 个函数，迁移里的 CREATE EXTENSION 改写成空操作
        try {
          await c.query(readFileSync(path.join(__dirname, 'pgmq-shim.sql'), 'utf8'));
          console.log('[db] pgmq 以 schema 模式安装');
        } catch (e) {
          console.log(`[db] pgmq shim 失败: ${String(e.message).split('\n')[0]}`);
        }
      }
    }

    const pending = files.filter((f) => !done.has(f));
    if (pending.length === 0) {
      console.log(`[db] 使用已有数据（schema 已最新 ${done.size}/${files.length}）`);
    } else {
      console.log(
        fresh ? `[db] 安装 ${pending.length} 个迁移…` : `[db] 发现 ${pending.length} 个新迁移，追平…`,
      );
      let ok = 0;
      const failed = [];
      for (const f of pending) {
        try {
          let sql = readFileSync(path.join(MIG_DIR, f), 'utf8');
          if (!pgmqReady) {
            sql = sql.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+pgmq\s*;/gi, '-- pgmq: schema 模式已安装');
          }
          await c.query(sql);
          // 只有真执行成功才登记：失败的留给下次启动重试，不会被永久跳过
          await c.query(
            'INSERT INTO look_meta.schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING',
            [f],
          );
          done.add(f);
          ok++;
        } catch (e) {
          const msg = String(e.message).split('\n')[0].slice(0, 120);
          failed.push(`${f}: ${msg}`);
          console.log(`[db] 迁移失败 ${f}: ${msg}`);
        }
      }
      // 迁移里的 GRANT 未必覆盖全部对象
      for (const stmt of [
        'GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role',
        'GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role',
        'GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role',
      ]) await c.query(stmt);
      const tail = failed.length ? `，失败 ${failed.length} 个（下次启动重试）` : '';
      console.log(`[db] 迁移完成 ${ok}/${pending.length}${tail}`);
    }
    writeFileSync(MARKER, new Date().toISOString());

    // 单用户本地环境的关键一步：本仓库的 auth.uid() 读的是 GUC
    // `look.current_user_id`。云端靠 Supabase 从 JWT 里注入；本地 PostgREST 用
    // anon/service_role 连接，JWT 里没有 sub，于是 auth.uid() 恒为 null，
    // 所有依赖它的 RPC 直接 RAISE 'Not authenticated' —— 表现就是「项目创建失败」。
    //
    // 必须用 ALTER DATABASE 而不是 ALTER ROLE：PostgREST 是以 authenticator 登录后
    // 再 SET ROLE 切到 anon，而角色级设置只在「以该角色登录」时才会应用，SET ROLE
    // 不会带上它 —— 实测 ALTER ROLE 完全无效。数据库级设置在连接建立时生效，
    // 之后切角色也不会被清掉。
    await c.query(`ALTER DATABASE ${DB_NAME} SET look.current_user_id = '${conf.localUserId}'`);

    // 确保本地用户存在（前端外键会引用）
    await c.query(
      `INSERT INTO auth.users (id, email) VALUES ($1,$2)
       ON CONFLICT (id) DO NOTHING`,
      [conf.localUserId, conf.localUserEmail],
    ).catch(() => {});
  } finally {
    await c.end();
  }
}

// ---------------------------------------------------------------- PostgREST
// 二进制落点两种：打包版随 runtime/postgrest 一起发；开发版还在 .local-stack/postgrest。
// 不猜，按顺序找，都找不到直接把找过的路径打出来。
function resolvePostgrestBin() {
  const candidates = [
    process.env.LOOK_POSTGREST_BIN,
    path.join(__dirname, 'postgrest', 'postgrest.exe'),
    path.join(__dirname, '..', '..', '..', '.local-stack', 'postgrest', 'postgrest.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(`找不到 postgrest.exe，已尝试:\n  ${candidates.join('\n  ')}`);
}

let rest = null;
function startRest() {
  rest = spawn(resolvePostgrestBin(), [], {
    env: {
      ...process.env,
      // Windows 构建动态链接 libpq.dll，缺了会以 0xC0000135 静默退出
      PATH: `${PG_BIN};${process.env.PATH || ''}`,
      PGRST_DB_URI: `postgres://postgres:${conf.dbPassword}@127.0.0.1:${GW.dbPort}/${DB_NAME}`,
      PGRST_DB_SCHEMAS: 'public,storage',
      PGRST_DB_ANON_ROLE: 'service_role',
      PGRST_JWT_SECRET: JWT_SECRET,
      PGRST_SERVER_PORT: String(GW.restPort),
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  rest.stdout.on('data', (d) => process.stdout.write('[rest] ' + d));
  rest.stderr.on('data', (d) => {
    const s = String(d);
    if (!/Schema cache|listening/i.test(s)) process.stdout.write('[rest] ' + s);
  });
  rest.on('error', (e) => console.log('[rest] 启动失败:', e.message));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitRest(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(200);
    try {
      const r = await fetch(`http://127.0.0.1:${GW.restPort}/`);
      if (r.status < 500) return true;
    } catch {}
  }
  return false;
}

// ---------------------------------------------------------------- 主流程
let gateway = null;
let shuttingDown = false;

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[stop] 正在关闭…');
  if (gateway) await new Promise((r) => gateway.close(r)).catch(() => {});
  if (rest && !rest.killed) rest.kill();
  await sleep(600);
  await pg.stop().catch(() => {});
  console.log('[stop] 已全部停止');
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

try {
  await startDatabase();
  startRest();
  if (!(await waitRest())) throw new Error('PostgREST 未在 20 秒内就绪');

  // 关键：网关和 PostgREST 必须用同一个 secret 签 JWT
  // 必须跟 PostgREST 用同一个 secret，否则网关签的 token 到了 PostgREST 就是 PGRST301
  GW.jwtSecret = JWT_SECRET;
  const anonKey = mintJwt('anon', JWT_SECRET);
  gateway = createGateway();
  await new Promise((res, rej) => {
    gateway.once('error', rej);
    gateway.listen(GW.gatewayPort, '127.0.0.1', res);
  });

  console.log(`
╭─────────────────────────────────────────────
│ 本地栈已就绪（全部在 127.0.0.1，不连外网）
├─────────────────────────────────────────────
│ SUPABASE_URL      http://127.0.0.1:${GW.gatewayPort}
│ ANON_KEY          ${anonKey}
│ 数据目录          ${DATA_DIR}
│ 存储目录          ${GW.storageDir}
╰─────────────────────────────────────────────
`);
} catch (e) {
  console.log('[fatal]', e.message);
  await shutdown(1);
}