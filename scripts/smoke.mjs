/**
 * Functional smoke test for the Look API.
 *
 * Signs in with a real test account (Supabase password grant), then calls every
 * read endpoint the product depends on and reports status + server error text.
 * Anything that is not 200 is a bug worth naming; paid generation and payment
 * webhooks are deliberately excluded because they cost money or need a provider
 * callback.
 *
 * Usage:
 *   node scripts/smoke.mjs [baseUrl] [email] [password]
 *   baseUrl defaults to http://127.0.0.1:8080 (the single-port gateway)
 */
import { readFileSync } from "node:fs";

const BASE = (process.argv[2] ?? "http://127.0.0.1:8080").replace(/\/$/, "");

function envFile(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = envFile(
  new URL("../.env.local", import.meta.url).pathname.replace(
    /^\/([A-Za-z]:)/,
    "$1",
  ),
);
const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? env.SUPABASE_ANON_KEY;
const EMAIL = process.argv[3] ?? env.TEST_ACCOUNT_EMAIL ?? "demo@loomic.dev";
const PASSWORD = process.argv[4] ?? env.TEST_ACCOUNT_PASSWORD;

if (!PASSWORD) {
  console.error(
    "no password: pass it as argv[4] or set TEST_ACCOUNT_PASSWORD in .env.local",
  );
  process.exit(2);
}

const login = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "content-type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const session = await login.json();
if (login.status !== 200) {
  console.error(
    `LOGIN FAILED ${login.status}: ${JSON.stringify(session).slice(0, 200)}`,
  );
  process.exit(2);
}
const token = session.access_token;
const H = { Authorization: `Bearer ${token}`, accept: "application/json" };

async function call(method, path, body) {
  const started = Date.now();
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { ...H, "content-type": "application/json" } : H,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep raw */
  }
  return {
    status: res.status,
    ms: Date.now() - started,
    body: parsed,
    raw: text.slice(0, 160),
  };
}

const checks = [
  ["GET", "/api/health"],
  ["GET", "/api/viewer"],
  // /api/viewer/profile is PATCH-only (apps/server/src/http/viewer.ts:97)
  ["GET", "/api/viewer"],
  ["GET", "/api/credits"],
  ["GET", "/api/credits/transactions"],
  ["GET", "/api/projects"],
  ["GET", "/api/brand-kits"],
  ["GET", "/api/skills"],
  ["GET", "/api/workspaces/skills"],
  ["GET", "/api/models"],
  ["GET", "/api/image-models"],
  ["GET", "/api/video-models"],
  ["GET", "/api/fonts"],
  ["GET", "/api/subjects"],
  ["GET", "/api/jobs"],
  ["GET", "/api/providers/status"],
  ["GET", "/api/user-api-config"],
  ["GET", "/api/workspace/settings"],
  ["GET", "/api/skills/marketplace/search?q=logo"],
];

const results = [];
for (const [method, path] of checks) {
  const r = await call(method, path);
  results.push({ path, ...r });
}

// Detail endpoints need a real id, so derive them from the list responses.
const projects = results.find((r) => r.path === "/api/projects")?.body;
const firstProjectId = Array.isArray(projects)
  ? projects[0]?.id
  : projects?.projects?.[0]?.id;
if (firstProjectId) {
  const r = await call("GET", `/api/projects/${firstProjectId}`);
  results.push({ path: `/api/projects/:id`, ...r });
}

const kits = results.find((r) => r.path === "/api/brand-kits")?.body;
const firstKitId = Array.isArray(kits) ? kits[0]?.id : kits?.brandKits?.[0]?.id;
if (firstKitId) {
  const r = await call("GET", `/api/brand-kits/${firstKitId}`);
  results.push({ path: "/api/brand-kits/:id", ...r });
}

const bad = results.filter((r) => r.status !== 200);
console.log(`\n${EMAIL} @ ${BASE}\n`);
for (const r of results) {
  const mark = r.status === 200 ? "PASS" : "FAIL";
  const detail = r.status === 200 ? "" : ` ${r.raw.replace(/\s+/g, " ")}`;
  console.log(
    `${mark.padEnd(5)} ${String(r.status).padEnd(4)} ${String(r.ms).padStart(5)}ms  ${r.path}${detail}`,
  );
}
console.log(
  `\n${results.length - bad.length}/${results.length} pass, ${bad.length} fail`,
);
process.exit(bad.length === 0 ? 0 : 1);
