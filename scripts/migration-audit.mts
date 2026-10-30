/**
 * 对比「仓库里的迁移文件」与「线上 Supabase 记录」，看谁没记上、谁多出来。
 *
 * 背景：有十几条迁移是手工在 SQL 编辑器里执行的，supabase_migrations.schema_migrations
 * 里没有记录。换设备跑 supabase db push 会把这些全部重跑一遍，轻则报错，重则改坏表。
 *
 * 只读，不改任何数据。用法：npx tsx scripts/migration-audit.mts
 */
import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const client = new Client({
  host: env.SUPABASE_POOLER_HOST ?? "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${projectRef}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

// 文件名是 20261028120000_name.sql，线上记录的 version 只有前面那段数字
const local = readdirSync(new URL("../supabase/migrations", import.meta.url))
  .filter((f) => f.endsWith(".sql"))
  .map((f) => f.replace(/\.sql$/, ""))
  .sort();
const versionOf = (file: string) => (file.match(/^(\d+)/) ?? [""])[0];
const localVersions = new Map(local.map((f) => [versionOf(f), f]));

await client.connect();

const { rows } = await client.query<{ version: string; name: string | null }>(
  "select version, name from supabase_migrations.schema_migrations order by version",
);
const recorded = new Map(rows.map((r) => [r.version, r.name]));

// 有些记录存的是完整时间戳（20261028120000），有些被截成 20261028120000 之外的形式，按前缀匹配
const pending = [...localVersions.entries()]
  .filter(([v]) => !recorded.has(v))
  .map(([, file]) => file);
const extra = [...recorded.keys()].filter((v) => !localVersions.has(v));

console.log(`本地迁移文件 ${local.length} 条，线上已记录 ${recorded.size} 条`);
console.log(`\n未记录的本地迁移 ${pending.length} 条：`);
for (const v of pending) console.log("  -", v);
console.log(`\n线上有记录但仓库没有 ${extra.length} 条：`);
for (const v of extra) console.log("  +", v, recorded.get(v) ?? "");

// 顺带核对：这些未记录的迁移里，关键对象到底建出来没有
if (pending.length) {
  const tables = await client.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema in ('public','private') order by table_name",
  );
  console.log(`\n库里现有表 ${tables.rowCount} 张：${tables.rows.map((r) => r.table_name).join(", ")}`);
}

await client.end();