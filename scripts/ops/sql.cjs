// sql.cjs — direct PG query tool (worker role, tenant-suffixed username).
// Usage: node scripts/ops/sql.cjs "SELECT count(*) FROM projects"
// NOTE: loomic_worker cannot ALTER/GRANT non-owned tables (owner=postgres/
// supabase_admin). DDL on platform-owned tables needs Dashboard access.
const fs = require("fs");
const path = require("path");
const { Client } = require(path.join(__dirname, "../../node_modules/pg"));

const envPath = path.join(__dirname, "../../.env.local");
const env = fs.readFileSync(envPath, "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();

const rawUrl = pick("SUPABASE_DB_URL");
const u = new URL(rawUrl);
// Session Pooler requires the tenant suffix in the username.
const tenant = u.username.split(".")[1] ?? "";
const pgUrl = `postgresql://loomic_worker${tenant ? "." + tenant : ""}:${encodeURIComponent(decodeURIComponent(u.password))}@${u.hostname}:${u.port || 5432}${u.pathname}${u.search}`;

const sql = process.argv.slice(2).join(" ");
if (!sql) {
  console.error('usage: node sql.cjs "SELECT ..."');
  process.exit(1);
}

const client = new Client({
  connectionString: pgUrl,
  ssl: { rejectUnauthorized: false },
});
(async () => {
  await client.connect();
  try {
    const r = await client.query(sql);
    console.table(r.rows);
  } catch (e) {
    console.error("SQL error:", e.message);
  }
  await client.end();
})();
