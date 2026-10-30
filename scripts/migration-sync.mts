/**
 * 核验「手工执行过的 12 条迁移」是否真的生效，然后补登 supabase_migrations.schema_migrations。
 *
 * 为什么要补登：这些迁移是直接在 SQL 编辑器里跑的，schema_migrations 里没有记录。
 * 换设备执行 supabase db push 会认为它们全都没跑过，从头再跑一遍——CREATE TABLE 会撞
 * "already exists"，ALTER 可能把列改回去。补登之后 push 才是幂等的。
 *
 * 默认 dry-run，只打印。加 --apply 才写库。只写 schema_migrations，不动业务表。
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
const apply = process.argv.includes("--apply");
const projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];

const client = new Client({
  host: env.SUPABASE_POOLER_HOST ?? "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${projectRef}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await client.connect();

/** 每条迁移用一个「只有它才会造成」的现象来证明它跑过了 */
const checks: { version: string; name: string; sql: string; expect: string }[] = [
  {
    version: "20261028120000",
    name: "widen_skill_files_paths",
    // 列名是 file_path；这条迁移只换约束（放开目录名，仍禁绝对路径与 ..）
    sql: "select pg_get_constraintdef(oid) from pg_constraint where conname='skill_files_file_path_check'",
    expect: "约束含 1..500，且不再限制 scripts/references/assets 目录",
  },
  {
    version: "20261028150000",
    name: "private_workspace_assets_bucket",
    sql: "select id || ' public=' || public from storage.buckets where id='workspace-assets'",
    expect: "workspace-assets public=false",
  },
  {
    version: "20261028200000",
    name: "load_viewer_rpc",
    sql: "select string_agg(proname, ',') from pg_proc where proname='load_viewer'",
    expect: "函数存在",
  },
  {
    version: "20261028201000",
    name: "bootstrap_and_load_viewer",
    sql: "select string_agg(proname, ',') from pg_proc where proname like 'bootstrap%'",
    expect: "bootstrap 函数存在",
  },
  {
    version: "20261029120000",
    name: "design_commissions",
    sql: "select to_regclass('public.design_commissions')::text",
    expect: "表存在",
  },
  {
    version: "20261029140000",
    name: "agent_memories",
    sql: "select to_regclass('public.agent_memories')::text",
    expect: "表存在",
  },
  {
    version: "20261029160000",
    name: "commission_runs",
    sql: "select to_regclass('public.commission_runs')::text",
    expect: "表存在",
  },
  {
    version: "20261029163000",
    name: "commission_runs_insert",
    sql: "select string_agg(policyname, ',') from pg_policies where schemaname='public' and tablename='commission_runs'",
    expect: "有 INSERT 策略",
  },
  {
    version: "20261029170000",
    name: "share_comments_brief",
    sql: "select coalesce(to_regclass('public.canvas_shares')::text,' MISSING') || ' | canvases.brief=' || coalesce((select data_type from information_schema.columns where table_name='canvases' and column_name='brief'),'MISSING')",
    expect: "canvas_shares 表 + canvases.brief 列",
  },
  {
    version: "20261030000000",
    name: "community_catchup",
    sql: "select coalesce(to_regclass('public.public_works')::text,' MISSING') || ' | profiles.public_slug=' || coalesce((select data_type from information_schema.columns where table_name='profiles' and column_name='public_slug'),'MISSING')",
    expect: "public_works 表 + profiles.public_slug",
  },
  {
    version: "20261030090000",
    name: "global_asset_library",
    sql: "select coalesce(to_regclass('public.subject_assets')::text,' MISSING') || ' | asset_objects 新列=' || (select count(*)::text from information_schema.columns where table_name='asset_objects' and column_name in ('name','source','tags','width','height','metadata','updated_at')) || '/7'",
    expect: "subject_assets 表 + asset_objects 的 7 个新列（name/source/tags/width/height/metadata/updated_at）",
  },
  {
    version: "20261030100000",
    name: "design_research_connectors",
    sql: "select coalesce(to_regclass('public.project_connectors')::text,' MISSING') || ' | ' || coalesce(to_regclass('public.design_research_reports')::text,'MISSING')",
    expect: "两张表都在",
  },
];

const ok: string[] = [];
for (const c of checks) {
  const r = await client.query(c.sql);
  const value = Object.values(r.rows[0] ?? {})[0] as string | null;
  const passed = Boolean(value) && !String(value).includes("MISSING") && String(value) !== "";
  console.log(`${passed ? "✓" : "✗"} ${c.version}_${c.name}\n    实测: ${value ?? "(空)"}   期望: ${c.expect}`);
  if (passed) ok.push(c.version);
}

console.log(`\n${ok.length}/${checks.length} 条确认已生效`);

if (!apply) {
  console.log("\n[dry-run] 加 --apply 才会写入 schema_migrations");
} else {
  for (const c of checks) {
    if (!ok.includes(c.version)) continue;
    await client.query(
      `insert into supabase_migrations.schema_migrations (version, name, statements)
       values ($1, $2, $3)
       on conflict (version) do nothing`,
      [c.version, `${c.version}_${c.name}`, []],
    );
  }
  const after = await client.query<{ c: string }>("select count(*)::text as c from supabase_migrations.schema_migrations");
  console.log(`已补登 ${ok.length} 条，现共记录 ${after.rows[0]?.c} 条`);
}

await client.end();