/**
 * 线上健康度统计：从真实数据里找「反复出现的失败」，而不是靠猜。
 * 只读 SELECT。
 */
import { readFileSync } from "node:fs";
import { Client } from "pg";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const c = new Client({
  host: env.SUPABASE_POOLER_HOST ?? "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${projectRef}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await c.connect();

const q = async (label: string, sql: string, params: unknown[] = []) => {
  const r = await c.query(sql, params);
  console.log(`\n== ${label} ==`);
  if (!r.rows.length) return console.log("  (无数据)");
  for (const row of r.rows) console.log("  " + Object.entries(row).map(([k, v]) => `${k}=${v}`).join("  "));
};

await q("run 状态分布（全量）", "select status, count(*) from agent_runs group by status order by count desc");
await q("run 失败原因", "select coalesce(error_code,'(none)') as code, count(*) from agent_runs where status='failed' group by 1 order by count desc limit 8");
await q("近期失败的 run（最近 10 条）", "select left(id::text,8) as id, left(coalesce(error_message,'')::text,90) as msg, created_at from agent_runs where status='failed' order by created_at desc limit 10");
await q("job 状态分布", "select job_type, status, count(*) from background_jobs group by 1,2 order by 1,2");
await q("卡住的 job（非终态且超过 30 分钟）", "select job_type, status, count(*), min(created_at) as oldest from background_jobs where status in ('queued','running') and created_at < now() - interval '30 minutes' group by 1,2");
await q("job 失败原因", "select coalesce(error_code,'(none)') as code, count(*) from background_jobs where status='failed' group by 1 order by count desc limit 8");
await q("画布体量 Top5", "select left(id::text,8) as id, pg_column_size(content) as bytes, coalesce(jsonb_array_length(content->'elements'),0) as elements from canvases order by pg_column_size(content) desc limit 5");
await q("重复元素的画布", "select left(c.id::text,8) as canvas, count(*) as imgs, count(distinct e->>'fileId') as distinct_files from canvases c, jsonb_array_elements(coalesce(c.content->'elements','[]'::jsonb)) e where e->>'type'='image' and coalesce((e->>'isDeleted')::boolean,false)=false group by c.id having count(*) <> count(distinct e->>'fileId') limit 5");

await q("accepted/running 卡了多久", "select status, left(id::text,8) as id, round(extract(epoch from (now()-created_at))) as age_sec, left(coalesce(error_message,'')::text,60) as msg from agent_runs where status in ('accepted','running') order by created_at");
await q("agent_runs 平均耗时", "select round(avg(extract(epoch from (updated_at-created_at)))) as avg_sec, round(max(extract(epoch from (updated_at-created_at)))) as max_sec, count(*) from agent_runs where status='completed'");

await c.end();