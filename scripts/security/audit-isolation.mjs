// Tenant-isolation audit: what does the database actually enforce?
// Prints table-level RLS state, every policy, and tables that are wide open.
import pg from "pg";

const client = new pg.Client({
  host:
    process.env.SUPABASE_POOLER_HOST ||
    "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${process.env.SUPABASE_PROJECT_ID || new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]}`,
  database: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
});
await client.connect();

const tables = await client.query(`
  select c.relname as table,
         c.relrowsecurity as rls,
         c.relforcerowsecurity as forced,
         (select count(*) from pg_policies p where p.tablename = c.relname and p.schemaname='public') as policies
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
   order by c.relname
`);

console.log("== 表级 RLS ==");
const open = [];
for (const r of tables.rows) {
  const flag = r.rls ? (r.forced ? "FORCED" : "on    ") : "OFF   ";
  if (!r.rls) open.push(r.table);
  console.log(
    `  ${flag} policies=${String(r.policies).padStart(2)}  ${r.table}`,
  );
}
console.log(`\n未启用 RLS 的表: ${open.length ? open.join(", ") : "无"}`);

console.log("\n== 政策明细（仅列出与租户相关的谓词） ==");
const pol = await client.query(`
  select tablename, policyname, cmd, roles::text as roles,
         coalesce(qual,'') as using_expr,
         coalesce(with_check,'') as check_expr
    from pg_policies
   where schemaname = 'public'
   order by tablename, policyname
`);
let weak = [];
for (const p of pol.rows) {
  const expr = `${p.using_expr} ${p.check_expr}`;
  const scoped =
    /auth\.uid\(\)|workspace_id|owner_id|created_by|user_id|is_workspace/.test(
      expr,
    );
  if (!scoped) weak.push(`${p.tablename}.${p.policyname} [${p.cmd}]`);
  console.log(
    `  ${p.tablename.padEnd(24)} ${p.policyname.slice(0, 42).padEnd(42)} ${p.cmd.padEnd(6)} ${scoped ? "scoped" : "OPEN?!!"} ${expr.replace(/\s+/g, " ").slice(0, 90)}`,
  );
}
console.log(
  `\n谓词里看不到租户条件的政策: ${weak.length ? weak.join(" | ") : "无"}`,
);

console.log("\n== 租户归属列（哪些表带 workspace_id/owner/user 归属） ==");
const cols = await client.query(`
  select table_name, string_agg(column_name, ', ' order by column_name) as cols
    from information_schema.columns
   where table_schema='public'
     and column_name in ('workspace_id','user_id','owner_id','created_by','project_id','canvas_id')
   group by table_name order by table_name
`);
for (const r of cols.rows)
  console.log(`  ${r.table_name.padEnd(26)} ${r.cols}`);

console.log("\n== storage buckets + object policies ==");
const buckets = await client.query(
  `select id, public from storage.buckets order by id`,
);
for (const b of buckets.rows)
  console.log(`  bucket ${b.id} public=${b.public}`);
const objPol = await client.query(`
  select policyname, cmd, coalesce(qual,'') as using_expr
    from pg_policies where schemaname='storage' and tablename='objects'
`);
for (const p of objPol.rows) {
  console.log(
    `  policy ${p.policyname} [${p.cmd}] ${p.using_expr.replace(/\s+/g, " ").slice(0, 110)}`,
  );
}

console.log("\n== 数据实际分布（每个 workspace 的行数） ==");
for (const t of [
  "projects",
  "canvases",
  "skills",
  "brand_kits",
  "chat_sessions",
]) {
  const hasWs = await client.query(
    `select 1 from information_schema.columns where table_schema='public' and table_name=$1 and column_name='workspace_id'`,
    [t],
  );
  if (!hasWs.rowCount) {
    console.log(`  ${t}: 无 workspace_id 列`);
    continue;
  }
  const r = await client.query(
    `select workspace_id, count(*)::int as n from public.${t} group by workspace_id order by n desc limit 5`,
  );
  console.log(
    `  ${t}: ${r.rows.map((x) => `${String(x.workspace_id).slice(0, 8)}=${x.n}`).join(" ")}`,
  );
}

await client.end();
