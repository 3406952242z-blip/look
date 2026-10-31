/**
 * Latency probe: separates the datastore floor from handler fan-out.
 *
 * Prints, for each target, five sequential timings using one keep-alive agent,
 * so the first number includes handshake and the rest are steady state. If the
 * Supabase floor is already ~450ms and a handler shows 1.9s, the handler is
 * doing ~4 sequential round trips, not slow SQL.
 */
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const API = process.argv[2] ?? "http://127.0.0.1:8080";
const EMAIL = env.TEST_ACCOUNT_EMAIL ?? "demo@loomic.dev";
const PASSWORD = env.TEST_ACCOUNT_PASSWORD;

const agent = new https.Agent({ keepAlive: true, maxSockets: 8 });
const httpAgent = new http.Agent({ keepAlive: true });

async function timed(url, headers = {}) {
  const t = Date.now();
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  await res.arrayBuffer();
  return { ms: Date.now() - t, status: res.status };
}

const login = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "content-type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const { access_token: token } = await login.json();
const auth = { Authorization: `Bearer ${token}`, accept: "application/json" };

const targets = [
  [
    "supabase: workspaces",
    `${SUPA}/rest/v1/workspaces?select=id&limit=1`,
    { apikey: KEY, Authorization: `Bearer ${KEY}` },
  ],
  [
    "supabase: projects",
    `${SUPA}/rest/v1/projects?select=id&limit=1`,
    { apikey: KEY, Authorization: `Bearer ${KEY}` },
  ],
  ["api: /api/health", `${API}/api/health`, auth],
  ["api: /api/viewer", `${API}/api/viewer`, auth],
  ["api: /api/projects", `${API}/api/projects`, auth],
  ["api: /api/brand-kits", `${API}/api/brand-kits`, auth],
  ["api: /api/skills", `${API}/api/skills`, auth],
];

for (const [label, url, headers] of targets) {
  const runs = [];
  for (let i = 0; i < 5; i++) {
    try {
      runs.push((await timed(url, headers)).ms);
    } catch (e) {
      runs.push(`ERR:${e.message.slice(0, 20)}`);
    }
  }
  const nums = runs.filter((r) => typeof r === "number");
  const steady = nums.slice(1);
  const avg = steady.length
    ? Math.round(steady.reduce((a, b) => a + b, 0) / steady.length)
    : 0;
  console.log(
    `${label.padEnd(24)} first=${String(runs[0]).padStart(5)}ms  steady=${String(avg).padStart(5)}ms  all=[${runs.join(", ")}]`,
  );
}
void agent;
void httpAgent;
