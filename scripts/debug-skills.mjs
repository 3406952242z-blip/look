/** Why the skills page is empty: ask the same endpoint the page asks, as the same user. */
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
      email: "demo@loomic.dev",
      password: "LookDemo2026!",
    }),
  },
);
const { access_token: token } = await login.json();
const H = { Authorization: `Bearer ${token}`, accept: "application/json" };

for (const path of ["/api/workspaces/skills", "/api/skills"]) {
  const res = await fetch(`http://127.0.0.1:8080${path}`, { headers: H });
  const body = await res.text();
  let n = "?";
  try {
    const j = JSON.parse(body);
    n = Array.isArray(j) ? j.length : (j.skills ?? []).length;
  } catch {}
  console.log(
    `${res.status} ${path} count=${n} ${body.slice(0, 180).replace(/\s+/g, " ")}`,
  );
}
