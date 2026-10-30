import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const envPath = path.resolve(process.cwd(), ".env.local");
const env: Record<string, string> = {};
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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
  statement_timeout: 60000,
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
  "dup_indexes",
  `select t.relname, array_agg(i.relname) as idxs, x.indkey::text as cols
   from pg_index x join pg_class i on i.oid=x.indexrelid
   join pg_class t on t.oid=x.indrelid
   where t.relnamespace='public'::regnamespace
   group by t.relname, x.indkey having count(*)>1`,
);

await q(
  "drift_tables",
  `select c.relname, c.relrowsecurity,
          pg_size_pretty(pg_total_relation_size(c.oid)) as size
   from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r'
     and c.relname in ('subject_assets','email_verification_codes','user_api_configs')
   order by 1`,
);

await q(
  "drift_cols",
  `select table_name, column_name, data_type
   from information_schema.columns
   where table_schema='public'
     and table_name in ('subject_assets','email_verification_codes','user_api_configs')
   order by table_name, ordinal_position`,
);

await q(
  "drift_policies",
  `select tablename, policyname, cmd, roles::text, qual, with_check
   from pg_policies where schemaname='public'
     and tablename in ('subject_assets','email_verification_codes','user_api_configs')`,
);

await q(
  "anon_table_grants",
  `select table_name, string_agg(distinct privilege_type, ',') as privs
   from information_schema.role_table_grants
   where table_schema='public' and grantee='anon'
   group by table_name order by 1`,
);

await q(
  "schema_usage",
  `select n.nspname,
          has_schema_privilege('anon', n.oid, 'USAGE') as anon_usage,
          has_schema_privilege('authenticated', n.oid, 'USAGE') as auth_usage
   from pg_namespace n where n.nspname in ('public','private','langgraph','storage','extensions')`,
);

await q(
  "canvas_sizes",
  `select id, project_id, pg_column_size(content) as content_bytes
   from public.canvases order by content_bytes desc limit 8`,
);

await q(
  "big_columns",
  `select 'chat_messages.tool_activities' as col, sum(pg_column_size(tool_activities)) as bytes from public.chat_messages
   union all
   select 'chat_messages.content_blocks', sum(pg_column_size(content_blocks)) from public.chat_messages
   union all
   select 'chat_messages.content', sum(pg_column_size(content)) from public.chat_messages`,
);

await q("agent_runs_rows", `select status, count(*) from public.agent_runs group by 1`);

await q(
  "job_attempts",
  `select id, status, attempt_count, max_attempts, queue_name, job_type from public.background_jobs order by created_at desc limit 10`,
);

await q(
  "credit_anomaly",
  `select cb.workspace_id, cb.balance,
          (select coalesce(sum(amount),0) from public.credit_transactions ct where ct.workspace_id=cb.workspace_id) as ledger_sum,
          (select count(*) from public.credit_transactions ct where ct.workspace_id=cb.workspace_id) as tx_count
   from public.credit_balances cb`,
);

await q(
  "tenant_mismatch_assets",
  `select count(*) from public.asset_objects ao
   join public.projects p on p.id=ao.project_id
   where p.workspace_id <> ao.workspace_id`,
);

await q(
  "orphan_asset_rows",
  `select count(*) filter (where o.id is null) as missing_objects,
          count(*) as total
   from public.asset_objects ao
   left join storage.objects o on o.bucket_id = ao.bucket and o.name = ao.object_path`,
);

await q(
  "storage_object_counts",
  `select bucket_id, count(*) as objects, pg_size_pretty(coalesce(sum((metadata->>'size')::bigint),0)) as bytes
   from storage.objects group by 1 order by 2 desc`,
);

await q(
  "multi_primary_canvas",
  `select project_id, count(*) from public.canvases where is_primary group by 1 having count(*)>1`,
);

await q(
  "projects_no_canvas",
  `select count(*) from public.projects p where not exists (select 1 from public.canvases c where c.project_id=p.id)`,
);

await q(
  "daily_claims_dup",
  `select workspace_id, claim_date, count(*) from public.daily_credit_claims group by 1,2 having count(*)>1`,
);

await client.end();