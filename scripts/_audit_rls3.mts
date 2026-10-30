import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const client = new pg.Client({
  host: "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${env.SUPABASE_PROJECT_ID}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});
const q = async (label: string, sql: string) => {
  try {
    const r = await client.query(sql);
    console.log(`\n### ${label}`);
    console.log(JSON.stringify(r.rows, null, 1));
  } catch (e: any) {
    console.log(`\n### ${label} ERROR ${e.message}`);
  }
};
await client.connect();

await q(
  "profiles_public",
  `select id, is_public, public_slug, (email is not null) as has_email from public.profiles`,
);

await q("canvases_cols", `select column_name, data_type from information_schema.columns where table_schema='public' and table_name='canvases' order by ordinal_position`);

await q(
  "skills_state",
  `select slug, source, created_by is not null as user_owned, is_featured, length(skill_content) as content_len from public.skills order by source, slug`,
);

await q(
  "agent_memories_rows",
  `select id, user_id, workspace_id, project_id, scope, enabled from public.agent_memories`,
);

await q(
  "mem_cross_tenant",
  `select count(*) from public.agent_memories m
   join public.projects p on p.id = m.project_id
   where m.workspace_id is not null and p.workspace_id <> m.workspace_id`,
);

await q(
  "chat_session_thread_dupes",
  `select count(*) from (select thread_id from public.chat_sessions where thread_id is not null group by 1 having count(*)>1) x`,
);

await q(
  "settings_rows",
  `select workspace_id, default_model from public.workspace_settings`,
);

await q(
  "subscriptions_state",
  `select workspace_id, plan, lemon_squeezy_subscription_id is not null as has_ls from public.subscriptions`,
);

await q(
  "payment_events_idx",
  `select indexname, indexdef from pg_indexes where tablename='payment_events'`,
);

await q(
  "job_status_dist",
  `select status, count(*) from public.background_jobs group by 1`,
);

await q(
  "queued_old",
  `select count(*) as stuck from public.background_jobs where status in ('queued','running') and created_at < now() - interval '1 hour'`,
);

await q(
  "pgmq_queues",
  `select queue_name, is_partitioned, is_unlogged from pgmq.list_queues()`,
);

await q(
  "pending_msgs",
  `select 'image_generation_jobs' as q, count(*) from pgmq.q_image_generation_jobs
   union all select 'video_generation_jobs', count(*) from pgmq.q_video_generation_jobs
   union all select 'code_execution_jobs', count(*) from pgmq.q_code_execution_jobs`,
);

await q(
  "use_of_updated_at_trigger",
  `select tgname, tgrelid::regclass::text from pg_trigger where not tgisinternal order by 2`,
);

await client.end();