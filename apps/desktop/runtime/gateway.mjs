// 本地 Supabase 兼容网关
//
// 目的：产品里有 334 处 .from(...) 和 43 处 .storage、5 处 .auth.sign*，
// 它们全都在请求 `${SUPABASE_URL}/rest/v1/...`、`/storage/v1/...`、`/auth/v1/...`。
// 只要在这个端口上复刻这三条路径，产品代码一行都不用改。
//
//   /rest/v1/*     → PostgREST（数据层，已验证 6/6 通过）
//   /storage/v1/*  → 本地文件服务（对象存储顶替）
//   /auth/v1/*     → 本地 auth 服务（单用户）
//
// 监听 54321（Supabase 本地开发默认端口），内部服务只绑 127.0.0.1。
import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const CONFIG = {
  gatewayPort: Number(process.env.LOOK_GW_PORT || 54321),
  restPort: Number(process.env.LOOK_REST_PORT || 54322),
  dbPort: Number(process.env.LOOK_DB_PORT || 5433),
  dbName: process.env.LOOK_DB_NAME || 'look_local',
  dbUser: process.env.LOOK_DB_USER || 'postgres',
  dbPassword: process.env.LOOK_DB_PASSWORD || 'looklocaldev',
  jwtSecret: process.env.LOOK_JWT_SECRET || 'look-local-dev-jwt-secret-at-least-32-chars',
  // 与数据库同一个根目录（项目根下），删 .local-stack-data 即数据和文件一起清掉
  // 存储必须跟数据库同一个数据目录：删一个目录 = 卸载干净。
  // 不能靠 __dirname 相对退级，runtime/ 在仓库和安装包里层级不一样。
  storageDir:
    process.env.LOOK_STORAGE_DIR ||
    path.join(process.env.LOOK_DATA_DIR || path.join(__dirname, '..', '.local-stack-data'), 'storage'),
  // 本地单用户：所有请求都以这个身份处理
  localUserId: process.env.LOOK_USER_ID || '00000000-0000-4000-8000-000000000001',
  localUserEmail: process.env.LOOK_USER_EMAIL || 'local@look.local',
};

// ------------------------------------------------------------------ JWT
// Supabase 的 anon / service_role key 就是同一个 secret 签出的、role 不同的 HS256 JWT。
// 本地版照此签发，supabase-js 拿到就能直接用。
export function mintJwt(role, secret = CONFIG.jwtSecret, extra = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ role, iss: 'look-local', iat: now, exp: now + 60 * 60 * 24 * 365, ...extra });
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export const LOCAL_ANON_KEY = mintJwt('anon');
export const LOCAL_SERVICE_KEY = mintJwt('service_role');

// ------------------------------------------------------------------ CORS
// 前端跑在 :3000/:3100/:8080，网关在 :54321 —— 跨域，preflight 必须自己应答。
//
// 这里曾经回 ACAO: '*'。对本机 app 来说那等于把数据面交给互联网：任何网页
// 都能 fetch('http://127.0.0.1:54321/rest/v1/...') 读到全部数据并写回。
// 现在只回显白名单内的 Origin；不在名单里的一律 403（见 createGateway）。
const ALLOWED_ORIGINS = new Set([
  'http://127.0.0.1:3000', 'http://localhost:3000',
  'http://127.0.0.1:3100', 'http://localhost:3100',
  'http://127.0.0.1:8080', 'http://localhost:8080',
]);

// 返回：undefined = 请求没有 Origin（本机进程、curl、SSR，放行且不回 CORS 头）
//       null      = 有 Origin 但不在白名单（拒绝）
//       字符串    = 白名单内，原样回显
function originOf(req) {
  const origin = req.headers.origin;
  if (!origin) return undefined;
  return ALLOWED_ORIGINS.has(origin) ? origin : null;
}

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD',
    'Access-Control-Allow-Headers':
      'authorization,apikey,content-type,prefer,accept,accept-profile,content-profile,range,x-client-info,x-supabase-api-version,x-upsert,x-requested-with',
    'Access-Control-Expose-Headers': 'content-range,content-location,location,x-total-count',
    'Access-Control-Max-Age': '86400',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

// ------------------------------------------------------------------ 转发到 PostgREST
function proxyRest(req, res, restPath) {
  const body = [];
  req.on('data', (c) => body.push(c));
  req.on('end', () => {
    const payload = body.length ? Buffer.concat(body) : null;
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];
    // 本地单用户：统一以 service_role 身份访问，避免 RLS 把本地数据挡住。
    // 必须按当前 CONFIG.jwtSecret 现签 —— 编排层会在启动时把它改成持久化的随机 secret，
    // 模块加载时算好的常量会和 PostgREST 用的 secret 对不上（表现为 PGRST301）。
    const svcKey = mintJwt('service_role', CONFIG.jwtSecret);
    headers.authorization = `Bearer ${svcKey}`;
    headers.apikey = svcKey;
    if (payload) headers['content-length'] = String(payload.length);

    const up = http.request(
      { host: '127.0.0.1', port: CONFIG.restPort, path: restPath, method: req.method, headers },
      (ur) => {
        // PostgREST 自己会带 Access-Control-Allow-Origin: *。透传它的 CORS 头会和
        // 这里的白名单回显同时存在（且大小写不同 → 两个头），浏览器见到两个 ACAO
        // 直接判 CORS 失败。所以先剥掉上游的 CORS 头，只留网关这一份。
        const upstream = { ...ur.headers };
        for (const k of Object.keys(upstream)) {
          if (k.toLowerCase().startsWith('access-control-')) delete upstream[k];
        }
        res.writeHead(ur.statusCode || 502, { ...upstream, ...corsHeaders(req.__origin) });
        ur.pipe(res);
      },
    );
    up.on('error', (e) => {
      res.writeHead(502, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
      res.end(JSON.stringify({ code: 'PGRST_LOCAL_DOWN', message: `PostgREST 未启动: ${e.message}` }));
    });
    if (payload) up.write(payload);
    up.end();
  });
}

// ------------------------------------------------------------------ storage
// 复刻 /storage/v1 的下标：object（上传/下载/删除）、bucket、以及签名 URL。
// 元数据写进 Postgres 的 storage.objects，字节落在本地磁盘。
function storageBucketDir(bucket) {
  const d = path.join(CONFIG.storageDir, bucket);
  mkdirSync(d, { recursive: true });
  return d;
}

function safeJoin(bucket, name) {
  const p = path.join(storageBucketDir(bucket), name.replace(/^\/+/, ''));
  const root = path.resolve(storageBucketDir(bucket));
  if (!path.resolve(p).startsWith(root)) return null; // 防目录穿越
  return p;
}

async function handleStorage(req, res, subPath, url) {
  // GET /storage/v1/object/<bucket>/<name>       下载
  // POST /storage/v1/object/<bucket>/<name>      上传
  // DELETE /storage/v1/object/<bucket>/<name>    删除
  // POST /storage/v1/object/list/<bucket>        列目录
  // GET /storage/v1/object/sign/...              签名 URL（本地无需签名，直接返回自身）
  const parts = subPath.split('/').filter(Boolean);

  // 注意：parts 已经 filter(Boolean)，下标从 0 开始（'object' 在 parts[0]）
  // 签名 URL：本地没有过期概念，签一个带 token 的地址即可
  // 真实的签名路径是 /storage/v1/object/sign/<bucket>/<name> —— 走到这里时
  // /storage/v1 已经被剥掉，parts 是 ['object','sign',bucket,...]。
  // 以前这里判断的是 parts[0] === 'sign'，永远不成立：签名请求掉进下面的
  // 对象下载分支，拿 bucket='sign' 去找文件 → 404 → storage-js 拿到
  // data.signedURL === undefined，再拼成 `${this.url}` + undefined，
  // 最终写进画布的 dataURL 就是 `http://127.0.0.1:54321/storage/v1undefined`，
  // 表现为"图插进去了但永远裂图"。
  // 两种前缀都认，避免别处再拼一次 /sign。
  if ((parts[0] === 'object' && parts[1] === 'sign' && parts[2]) || (parts[0] === 'sign' && parts[1])) {
    const off = parts[0] === 'object' ? 2 : 1;
    const bucket = parts[off];
    const name = parts.slice(off + 1).join('/');
    res.writeHead(200, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
    // 本地没有过期概念：给一个指向自身对象端点的地址即可。
    // 字段名必须是 signedURL（storage-js 读的是它），相对路径则由它自己补前缀。
    res.end(
      JSON.stringify({ signedURL: `/object/${bucket}/${name}?token=local` }),
    );
    return;
  }

  // 列表
  if (parts[0] === 'list' && parts[1]) {
    const bucket = parts[1];
    const dir = storageBucketDir(bucket);
    const out = [];
    const walk = (d, prefix) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(d, e.name), `${prefix}${e.name}/`);
        else {
          const st = statSync(path.join(d, e.name));
          out.push({ name: `${prefix}${e.name}`, id: null, size: st.size, created_at: st.birthtime.toISOString() });
        }
      }
    };
    try { walk(dir, ''); } catch {}
    res.writeHead(200, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
    res.end(JSON.stringify(out));
    return;
  }

  // 对象读写：/object/<bucket>/<name...>
  //
  // 但 Supabase 的标准公共直链是 /object/public/<bucket>/<path>，
  // getPublicUrl 和分享页直链都长这个形状。不剥掉这层修饰段，
  // bucket 就会被当成 "public"，本地版所有公共直链一律 404 ——
  // 分享页打开是整片空白（图全裂），就是这么来的。
  if (parts[0] === 'object' && (parts[1] === 'public' || parts[1] === 'authenticated')) {
    parts.splice(1, 1);
  }
  if (parts[0] === 'object' && parts[1]) {
    const bucket = parts[1];
    const name = parts.slice(2).join('/');
    const file = safeJoin(bucket, name);
    if (!file) {
      res.writeHead(400, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
      res.end(JSON.stringify({ error: 'invalid path' }));
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!existsSync(file)) {
        res.writeHead(404, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
        res.end(JSON.stringify({ error: 'not_found', message: 'Object not found' }));
        return;
      }
      const st = statSync(file);
      res.writeHead(200, {
        'content-type': guessMime(name),
        'content-length': String(st.size),
        'cache-control': 'private, max-age=3600',
        ...corsHeaders(req.__origin),
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).pipe(res);
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      if (req.method === 'DELETE') {
        try { unlinkSync(file); } catch {}
        res.writeHead(200, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
        return res.end(JSON.stringify({ message: 'removed' }));
      }
      // 上传
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, Buffer.concat(chunks));
      res.writeHead(200, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
      res.end(JSON.stringify({ Key: `${bucket}/${name}`, Id: crypto.randomUUID() }));
    });
    return;
  }

  res.writeHead(404, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
  res.end(JSON.stringify({ error: 'not_found', path: subPath }));
}

function guessMime(name) {
  const ext = path.extname(name).toLowerCase();
  return {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.gif': 'image/gif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
    '.json': 'application/json', '.txt': 'text/plain', '.zip': 'application/zip',
  }[ext] || 'application/octet-stream';
}

// ------------------------------------------------------------------ auth
// 单用户本地模式：不校验密码，任何登录都返回同一个本地用户。
// 目的是让 5 处 .auth.signIn / signUp / getSession 调用有正确的结构可拿。
async function handleAuth(req, res, subPath) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch {}
    const now = Math.floor(Date.now() / 1000);
    const accessToken = mintJwt('authenticated', CONFIG.jwtSecret, {
      sub: CONFIG.localUserId,
      email: CONFIG.localUserEmail,
      aud: 'authenticated',
    });
    const mkUser = () => ({
      id: CONFIG.localUserId,
      aud: 'authenticated',
      role: 'authenticated',
      email: CONFIG.localUserEmail,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: { provider: 'local', providers: ['local'] },
      user_metadata: { full_name: 'Local User' },
      created_at: new Date(0).toISOString(),
    });
    const session = {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: 31536000,
      expires_at: now + 31536000,
      refresh_token: mintJwt('refresh', CONFIG.jwtSecret, { sub: CONFIG.localUserId }),
      user: mkUser(),
    };

    const send = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
      res.end(JSON.stringify(obj));
    };

    // GET /auth/v1/user      当前用户
    // GET /auth/v1/session   当前会话
    if (subPath === '/user' || subPath.startsWith('/user?')) return send(200, mkUser());
    if (subPath === '/settings') return send(200, { external: {}, disable_signup: false });
    // POST /auth/v1/token?grant_type=password|refresh_token
    if (subPath.startsWith('/token')) return send(200, session);
    // POST /auth/v1/signup
    if (subPath === '/signup') return send(200, { user: mkUser(), session });
    // POST /auth/v1/logout
    if (subPath === '/logout') return send(204, {});
    // POST /auth/v1/recover / otp / verify 等：本地一律成功
    if (subPath === '/recover' || subPath === '/otp' || subPath === '/verify') return send(200, {});
    // 默认返回当前会话，避免前端卡在加载态
    return send(200, session);
  });
}

// ------------------------------------------------------------------ 主服务
export function createGateway() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${CONFIG.gatewayPort}`);

    // 跨源闸门：浏览器发起的请求一定带 Origin，名单外的一律 403。
    // 不带 Origin 的是本机进程 / SSR / curl —— 那些本来就能直接读数据库文件，
    // 拦住它们没有安全收益，只会把服务端渲染弄坏。
    const origin = originOf(req);
    if (origin === null) {
      res.writeHead(403, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'origin_not_allowed' }));
    }
    req.__origin = origin;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req.__origin));
      return res.end();
    }

    // /rest/v1/* → PostgREST（去掉前缀）
    if (url.pathname.startsWith('/rest/v1')) {
      const restPath = url.pathname.slice('/rest/v1'.length) + url.search;
      return proxyRest(req, res, restPath || '/');
    }

    if (url.pathname.startsWith('/storage/v1')) {
      return handleStorage(req, res, url.pathname.slice('/storage/v1'.length), url);
    }

    if (url.pathname.startsWith('/auth/v1')) {
      return handleAuth(req, res, url.pathname.slice('/auth/v1'.length));
    }

    // 健康检查：也是给人看的状态页
    if (url.pathname === '/' || url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
      return res.end(JSON.stringify({
        service: 'look-local-gateway',
        upstream: { rest: CONFIG.restPort, database: `${CONFIG.dbName}@${CONFIG.dbPort}` },
        storage: CONFIG.storageDir,
        user: CONFIG.localUserId,
      }, null, 2));
    }

    res.writeHead(404, { 'content-type': 'application/json', ...corsHeaders(req.__origin) });
    res.end(JSON.stringify({ error: 'not_found', path: url.pathname }));
  });

  return server;
}

// 直接 `node gateway.mjs` 时独立启动（便于调试）
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  createGateway().listen(CONFIG.gatewayPort, '127.0.0.1', () => {
    console.log(`本地网关已启动 http://127.0.0.1:${CONFIG.gatewayPort}`);
    console.log(`  /rest/v1/*    → 127.0.0.1:${CONFIG.restPort} (PostgREST)`);
    console.log(`  /storage/v1/* → ${CONFIG.storageDir}`);
    console.log(`  /auth/v1/*    → 内置单用户`);
    console.log(`ANON_KEY=${LOCAL_ANON_KEY}`);
  });
}