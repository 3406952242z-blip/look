/**
 * 换设备最大的坑不是表，是 Storage bucket：桶是运行时建的，迁移里漏写就没人建。
 * 这个脚本把线上桶和仓库里的 create/drop 语句对一遍。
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
await client.connect();

const buckets = await client.query<{ id: string; public: boolean }>(
  "select id, public from storage.buckets order by id",
);
const sqlText = readdirSync(new URL("../supabase/migrations", import.meta.url))
  .filter((f) => f.endsWith(".sql"))
  .map((f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), "utf8"))
  .join("\n");

console.log("线上 Storage 桶：");
for (const b of buckets.rows) {
  const covered = sqlText.includes(`'${b.id}'`) || sqlText.includes(`"${b.id}"`);
  console.log(`${covered ? "✓" : "✗"} ${b.id.padEnd(24)} public=${b.public} ${covered ? "" : "← 迁移里没有，新环境不会自动创建"}`);
}

// 策略有没有写进迁移：表上的 policy 总数 vs 迁移里 create policy 的次数
const pol = await client.query<{ n: string }>(
  "select count(*)::text as n from pg_policies where schemaname in ('public','private')",
);
const creates = (sqlText.match(/create policy/gi) ?? []).length;
console.log(`\n线上策略 ${pol.rows[0]?.n} 条，迁移文件里 create policy ${creates} 次`);
console.log(`private schema 函数：${(await client.query("select count(*)::text as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'")).rows[0]?.n}`);

await client.end();