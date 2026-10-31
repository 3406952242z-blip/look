// Replicates how the worker connects: env from .env.local, connection string only (sslmode=require),
// trust coming from NODE_EXTRA_CA_CERTS (set in .env.local). No explicit ca passed.
const pg = require("D:/aaaaaa/Loomic/node_modules/pg");
const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.log("NO_SUPABASE_DB_URL");
  process.exit(1);
}
console.log(
  "NODE_EXTRA_CA_CERTS =",
  process.env.NODE_EXTRA_CA_CERTS || "(unset)",
);
const c = new pg.Client({
  connectionString: url,
  connectionTimeoutMillis: 15000,
});
c.connect()
  .then(() =>
    c.query("select current_user, (select count(*) from pgmq.list_queues()) q"),
  )
  .then((r) => {
    console.log(
      "WORKER_STYLE_CONNECT_OK",
      r.rows[0].current_user,
      "queues:",
      r.rows[0].q,
    );
    return c.end();
  })
  .catch((e) => {
    console.log("WORKER_STYLE_CONNECT_FAIL", e.message.slice(0, 200));
    process.exit(0);
  });
