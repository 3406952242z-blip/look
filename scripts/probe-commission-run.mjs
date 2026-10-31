/**
 * End-to-end: create a commission, run it once, confirm the image landed in storage
 * and the row recorded the run. Then decide separately whether to keep it.
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const login = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: {
      apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: "test@loomic.dev",
      password: env.TEST_ACCOUNT_PASSWORD,
    }),
  },
);
const { access_token } = await login.json();
const H = {
  authorization: `Bearer ${access_token}`,
  "content-type": "application/json",
};
const base = "http://127.0.0.1:8080";

const created = await fetch(`${base}/api/commissions`, {
  method: "POST",
  headers: H,
  body: JSON.stringify({
    name: "probe-commission",
    prompt:
      "极简构图：一张米白色纸面，中央一枚深墨绿色圆形印章，右下角一行细小衬线字，大量留白",
    cadence: "weekly",
    aspectRatio: "1:1",
  }),
}).then((r) => r.json());
const id = created.commission?.id;
console.log("created:", id);

const started = Date.now();
const run = await fetch(`${base}/api/commissions/${id}/run`, {
  method: "POST",
  headers: { authorization: H.authorization },
});
const body = await run.json();
console.log(`run → ${run.status} in ${Date.now() - started}ms`);
if (run.status !== 200) {
  console.log(JSON.stringify(body).slice(0, 300));
  process.exit(0);
}
console.log("imageUrl:", body.imageUrl?.slice(0, 120));
console.log(
  "runCount:",
  body.commission?.runCount,
  "| nextRunAt:",
  body.commission?.nextRunAt,
);

const head = await fetch(body.imageUrl, { method: "HEAD" });
console.log(
  "image HEAD →",
  head.status,
  head.headers.get("content-length"),
  "bytes",
);
console.log("commissionId (delete with this):", id);
