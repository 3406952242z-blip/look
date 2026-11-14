/**
 * @analytics — 产品漏斗与环境数据一屏输出。
 *
 * 用法：node scripts/funnel.mjs [--days 30]
 *
 * 只读。用 service_role 直连 PostgREST，不依赖任何第三方分析服务。
 * 事件在 analytics_events（前端上报）；转化用它 + 业务表交叉验证，
 * 避免「前端漏埋就少算」。
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const daysArg = args.indexOf("--days");
const DAYS = daysArg >= 0 ? Number(args[daysArg + 1]) || 30 : 30;

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("缺少 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const since = new Date(Date.now() - DAYS * 86400_000).toISOString();

async function count(table, query = "") {
  const res = await fetch(`${url}/rest/v1/${table}?select=id${query}`, {
    method: "HEAD",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: "count=exact",
      Range: "0-0",
    },
  });
  const range = res.headers.get("content-range") ?? "";
  const n = Number(range.split("/")[1]);
  return Number.isFinite(n) ? n : 0;
}

async function rows(path) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) return [];
  return res.json();
}

const [profiles, workspaces, projects, canvases, assets, shares, jobs] =
  await Promise.all([
    count("profiles"),
    count("workspaces"),
    count("projects"),
    count("canvases"),
    count("asset_objects"),
    count("share_links"),
    count("background_jobs"),
  ]);

const eventsAll = await count("analytics_events");
const eventsWindow = await count(
  "analytics_events",
  `&created_at=gte.${since}`,
);

// 事件 Top 榜（近 N 天）
const top = await rows(
  `analytics_events?select=name&created_at=gte.${since}&limit=5000`,
);
const tally = {};
for (const e of top) tally[e.name] = (tally[e.name] ?? 0) + 1;

// 出过图的 workspace（用资产表交叉验证，前端漏埋也不影响）
const assetRows = await rows("asset_objects?select=workspace_id&limit=5000");
const withImages = new Set(
  assetRows.map((a) => a.workspace_id).filter(Boolean),
);

// 创建过项目的 workspace
const projRows = await rows("projects?select=workspace_id&limit=5000");
const withProjects = new Set(
  projRows.map((p) => p.workspace_id).filter(Boolean),
);

const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(0)}%` : "—");
const bar = (n, max) =>
  "█".repeat(Math.max(0, Math.round((n / (max || 1)) * 24)));

console.log(`\n=== Look 产品漏斗（近 ${DAYS} 天）===\n`);
console.log(`注册用户          ${String(profiles).padStart(6)}`);
console.log(`工作空间          ${String(workspaces).padStart(6)}`);
console.log(
  `创建过项目的 WS   ${String(withProjects.size).padStart(6)}   ${pct(withProjects.size, workspaces)} of 工作空间`,
);
console.log(
  `出过图的 WS       ${String(withImages.size).padStart(6)}   ${pct(withImages.size, withProjects.size)} of 建过项目`,
);
console.log(`项目              ${String(projects).padStart(6)}`);
console.log(`画布              ${String(canvases).padStart(6)}`);
console.log(`资产(asset_objects)${String(assets).padStart(6)}`);
console.log(`分享链接          ${String(shares).padStart(6)}`);
console.log(`后台任务          ${String(jobs).padStart(6)}`);

console.log(`\n--- 埋点 ---`);
console.log(`全部事件          ${String(eventsAll).padStart(6)}`);
console.log(`近 ${DAYS} 天事件       ${String(eventsWindow).padStart(6)}`);

const entries = Object.entries(tally).sort((a, b) => b[1] - a[1]);
if (entries.length === 0) {
  console.log("（暂无事件：埋点已就绪，等真实使用产生数据）");
} else {
  const max = entries[0][1];
  console.log("");
  for (const [name, n] of entries.slice(0, 15)) {
    console.log(`${name.padEnd(24)} ${String(n).padStart(6)}  ${bar(n, max)}`);
  }
}
console.log("");
