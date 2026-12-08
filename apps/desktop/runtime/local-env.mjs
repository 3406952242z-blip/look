// 本地栈的环境装配 —— API 进程与 worker 进程必须拿到完全一样的一套。
//
// 为什么单独抽出来：这两个进程各自需要 SUPABASE_URL / SERVICE_KEY /
// SUPABASE_DB_URL。以前只有 api-local.mjs 里有这段逻辑，worker 压根没被启动，
// 于是「Agent 对话秒失败」「生图排队 30 秒无人领取」两个 bug 根因都在这里。
// 以后再要加进程，统一从这里取 env，别在各自脚本里再抄一遍。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 打包后 runtime/ 与 server/、web/ 平级，统一用环境变量注入，别猜路径
export const ROOT = process.env.LOOK_ROOT || path.resolve(__dirname, '..', '..', '..');
export const DATA_DIR = process.env.LOOK_DATA_DIR || path.join(ROOT, '.local-stack-data');
export const SERVER_DIR = process.env.LOOK_SERVER_DIR || path.join(ROOT, 'apps', 'server');

const KEYS = path.join(DATA_DIR, 'local-keys.json');
const CONFIG_FILE = path.join(DATA_DIR, 'local-config.json');
// 打包版没有 .env.local（那是有密钥的私人文件），读桌面端生成的那份
const ENV_FILE = process.env.LOOK_ENV_FILE || path.join(ROOT, '.env.local');

// 首次启动写给用户的配置模板。注释行解析时会跳过，不会污染 env。
const ENV_TEMPLATE = `# Look 桌面版配置 —— 填好后保存，重启应用生效。
# 这个文件只在你本机，不会上传，也不会进版本库。
# 不填也能用：画布、项目、导出、本地 AI 对话都正常，只是不能生图/生视频。

# ── 生图 / 生视频：至少配一个服务商 ─────────────────────────
# ① 阿里云百炼 DashScope（支持 qwen-image 系列，国内可直连）
#    申请：https://bailian.console.aliyun.com
QWEN_IMAGE_API_KEY=
# DASHSCOPE_API_BASE=https://dashscope.aliyuncs.com/api/v1
# QWEN_IMAGE_BASE_URL=https://dashscope.aliyuncs.com/api/v1
# IMAGE_DEFAULT_MODEL=qwen-image-3.0-pro

# ② 任何 OpenAI 兼容的网关 / 官方（Base URL 必填）
# OPENAI_API_KEY=
# OPENAI_API_BASE=https://api.openai.com/v1

# ③ Google Gemini
# GEMINI_IMAGE_API_KEY=
# GEMINI_IMAGE_API_BASE=

# ── 可选 ─────────────────────────────────────────────────
# 更多变量（视频模型、邮件、端口）见仓库根目录 .env.example
`;

export function buildLocalEnv({ port } = {}) {
  if (!existsSync(KEYS)) {
    console.error(`[fatal] 找不到本地密钥: ${KEYS}`);
    process.exit(1);
  }
  const keys = JSON.parse(readFileSync(KEYS, 'utf8'));
  const localCfg = existsSync(CONFIG_FILE)
    ? JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
    : {};

  // env 文件缺失不算致命：基础功能（画布、项目、登录）不需要 AI key。
  // 但新装用户根本不知道要建这个文件 —— 所以第一次启动就把模板写出来，
  // 用户填完重启即可；已存在则一个字都不改。
  let hasEnvFile = existsSync(ENV_FILE);
  if (!hasEnvFile) {
    try {
      writeFileSync(ENV_FILE, ENV_TEMPLATE, { encoding: 'utf8', flag: 'wx' });
      console.warn(`[warn] 未找到 ${ENV_FILE}，已生成配置模板（填好 key 后重启应用即可生图）`);
      hasEnvFile = true;
    } catch (err) {
      console.warn(`[warn] 未找到 ${ENV_FILE}，且模板写入失败（${err.code || err.message}），以空配置启动（AI 生成功能不可用）`);
    }
  }

  // 极简 .env 解析：支持 KEY=VALUE、引号、# 注释
  const env = { ...process.env };
  for (const raw of (hasEnvFile ? readFileSync(ENV_FILE, 'utf8') : '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[line.slice(0, i).trim()] = v;
  }

  // 覆盖成指向本地栈
  const gateway = `http://127.0.0.1:${process.env.LOOK_GW_PORT || 54321}`;
  env.SUPABASE_URL = gateway;
  env.NEXT_PUBLIC_SUPABASE_URL = gateway;
  env.SUPABASE_ANON_KEY = keys.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  env.SUPABASE_SERVICE_ROLE_KEY = keys.SERVICE_KEY;
  env.SUPABASE_SERVICE_KEY = keys.SERVICE_KEY;

  // Agent 线程持久化走「直连 Postgres」而不是 PostgREST（server/src/agent/runtime.ts）。
  // 端口/库名与 gateway.mjs、start-local.mjs 同一套默认值，并允许 env 覆盖，
  // 避免三处各写一个数。
  const dbPort = process.env.LOOK_DB_PORT || localCfg.dbPort || 5433;
  const dbName = process.env.LOOK_DB_NAME || localCfg.dbName || 'look_local';
  env.SUPABASE_DB_URL = `postgresql://postgres:${encodeURIComponent(localCfg.dbPassword ?? '')}@127.0.0.1:${dbPort}/${dbName}`;

  if (port) {
    env.PORT = String(port);
    env.LOOMIC_SERVER_PORT = String(port);
  }
  // 本地不扣积分、不发邮件
  env.LOOMIC_UNLIMITED_CREDITS = 'true';
  return env;
}
