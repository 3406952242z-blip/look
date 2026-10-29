/** Reproduce what the canvas route asks the API for, so a hang can be located. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const API = process.argv[2] ?? "http://127.0.0.1:8080";
const login = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: {
      apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: "demo@loomic.dev",
      password: "LookDemo2026!",
    }),
  },
);
const { access_token: token } = await login.json();
const H = { Authorization: `Bearer ${token}`, accept: "application/json" };

async function get(path) {
  const t = Date.now();
  const res = await fetch(API + path, {
    headers: H,
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  return {
    path,
    status: res.status,
    ms: Date.now() - t,
    body: text.slice(0, 220),
  };
}

const list = await get("/api/projects");
console.log(list.status, list.ms + "ms", list.path);
let projectId = null;
try {
  const parsed = JSON.parse(list.body + (list.body.endsWith("}") ? "" : ""));
  projectId = parsed[0]?.id ?? parsed.projects?.[0]?.id ?? null;
} catch {
  /* body truncated for printing; refetch fully */
  const full = await (
    await fetch(`${API}/api/projects`, { headers: H })
  ).json();
  projectId =
    (Array.isArray(full) ? full[0]?.id : full.projects?.[0]?.id) ?? null;
}
console.log("projectId:", projectId);

if (projectId) {
  for (const p of [
    `/api/projects/${projectId}`,
    `/api/projects/${projectId}/canvases`,
    `/api/skills`,
  ]) {
    const r = await get(p);
    console.log(
      `${r.status} ${String(r.ms).padStart(5)}ms ${r.path}  ${r.status === 200 ? "" : r.body.replace(/\s+/g, " ")}`,
    );
  }
}
