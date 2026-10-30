import { readFileSync } from "node:fs";
import { Client } from "pg";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const c = new Client({
  host: "aws-0-ap-southeast-1.pooler.supabase.com",
  port: 5432,
  user: `postgres.${ref}`,
  password: env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await c.connect();
const r = await c.query(
  "select column_name, data_type, udt_name from information_schema.columns where table_name='agent_runs' order by ordinal_position",
);
for (const row of r.rows) console.log(String(row.column_name).padEnd(18), row.data_type, String(row.udt_name));
const st = await c.query("select enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname like '%run_status%'");
console.log("run status 枚举:", st.rows.map((x) => x.enumlabel).join(", "));
await c.end();
