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
  const r = await client.query(sql);
  console.log(`\n### ${label}`);
  console.log(JSON.stringify(r.rows, null, 1));
};

await client.connect();

await q(
  "fn_privs",
  `select p.proname,
          pg_get_function_identity_arguments(p.oid) as args,
          p.prosecdef as secdef,
          coalesce(array_to_string(p.proconfig, ','), '') as config,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public','private') and p.prokind = 'f'
   order by n.nspname, p.proname`,
);

await q(
  "rls_tables_no_policy",
  `select c.relname, c.relrowsecurity
   from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r'
     and c.relrowsecurity
     and not exists (select 1 from pg_policy p where p.polrelid=c.oid)
   order by 1`,
);

await q(
  "tables_no_rls",
  `select c.relname
   from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname in ('public','langgraph') and c.relkind='r' and not c.relrowsecurity
   order by 1`,
);

await q(
  "policies",
  `select schemaname, tablename, policyname, cmd, roles::text, qual, with_check
   from pg_policies where schemaname='public' order by tablename, policyname`,
);

await q(
  "fk_without_index",
  `select con.conrelid::regclass::text as tbl,
          con.conname,
          pg_get_constraintdef(con.oid) as def
   from pg_constraint con
   where con.contype='f' and con.connamespace='public'::regnamespace
     and not exists (
       select 1 from pg_index i
       where i.indrelid = con.conrelid
         and i.indisvalid
         and (i.indkey::int2[])[0:array_length(con.conkey,1)-1] @> con.conkey
         and (i.indkey::int2[])[0:array_length(con.conkey,1)-1] <@ con.conkey
     )
   order by 1,2`,
);

await q(
  "table_stats",
  `select relname, n_live_tup, seq_scan, idx_scan, pg_size_pretty(pg_total_relation_size(relid)) as size
   from pg_stat_user_tables where schemaname='public'
   order by n_live_tup desc limit 45`,
);

await q(
  "unused_indexes",
  `select t.relname as tbl, i.relname as idx, s.idx_scan, pg_size_pretty(pg_relation_size(s.indexrelid)) as size
   from pg_stat_user_indexes s
   join pg_class i on i.oid=s.indexrelid
   join pg_class t on t.oid=s.relid
   where s.schemaname='public' and s.idx_scan=0
   order by pg_relation_size(s.indexrelid) desc limit 25`,
);

await q(
  "buckets",
  `select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id`,
);

await q(
  "storage_policies",
  `select policyname, cmd, roles::text, qual, with_check from pg_policies
   where schemaname='storage' and tablename='objects' order by policyname`,
);

await q(
  "dup_indexes",
  `select t.relname, array_agg(i.relname) as idxs, (i.indkey)::text
   from pg_index x join pg_class i on i.oid=x.indexrelid
   join pg_class t on t.oid=x.indrelid
   where t.relnamespace='public'::regnamespace
   group by t.relname, i.indkey having count(*)>1`,
);

await q(
  "constraints_check",
  `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def
   from pg_constraint where connamespace='public'::regnamespace and contype='c'
   order by 1,2`,
);

await q(
  "long_running_locks",
  `select count(*) from pg_stat_activity where state='active' and now()-query_start > interval '5 seconds'`,
);

await q("version", `select version(), current_user`);

await client.end();