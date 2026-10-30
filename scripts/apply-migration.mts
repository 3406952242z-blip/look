/**
 * 执行单条迁移文件并补登 schema_migrations。
 * 用法：npx tsx scripts/apply-migration.mts supabase/migrations/20261030110000_deliverables_bucket.sql
 */
import { readFileSync } from "node:fs";
import { Client } from "pg";

const rel = process.argv[2];
if (!rel) {
  console.error("缺少迁移文件路径");
  process.exit(1);
}
const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const file = rel.split(/[\\/]/).pop() ?? rel;
const version = (file.match(/^(\d+)/) ?? [""])[0];

const client = new Client({
  host: env.SUPABASE_POOLER_HOST ?? "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${projectRef}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const sql = readFileSync(new URL(`../${rel.replace(/\\/g, "/")}`, import.meta.url), "utf8");
await client.query(sql);
await client.query(
  `insert into supabase_migrations.schema_migrations (version, name, statements)
   values ($1, $2, array[]::text[]) on conflict (version) do nothing`,
  [version, file.replace(/\.sql$/, "")],
);
console.log(`已执行并补登 ${file}`);

const buckets = await client.query<{ id: string; public: boolean }>(
  "select id, public from storage.buckets order by id",
);
console.log("桶：", buckets.rows.map((b) => `${b.id}(public=${b.public})`).join(" "));
await client.end();