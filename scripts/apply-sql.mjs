/** Apply a single .sql file to the hosted database over the pooler. */
import { readFileSync } from "node:fs";
import pg from "pg";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const file = process.argv[2];
if (!file) throw new Error("usage: apply-sql.mjs <path.sql>");
const sql = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const client = new pg.Client({
  host: "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${process.env.SUPABASE_DB_PROJECT_REF ?? ""}`,  // 项目 ref，见 Supabase 控制台
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query(sql);
  console.log("applied:", file);
  const { rows } = await client.query(
    "select column_name, data_type from information_schema.columns where table_name = 'design_commissions' order by ordinal_position",
  );
  console.log("columns:", rows.map((r) => r.column_name).join(", "));
} finally {
  await client.end();
}
