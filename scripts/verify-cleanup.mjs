/** Post-cleanup verification: the 2-turn guard is back, catalog and installs match. */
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
const H = { authorization: `Bearer ${access_token}` };
const base = "http://127.0.0.1:8080";

const guard = await fetch(`${base}/api/skills/from-session`, {
  method: "POST",
  headers: { ...H, "content-type": "application/json" },
  body: JSON.stringify({ sessionId: "e2e5ea16-6f1f-4ba5-8aed-5fd5c32eacf8" }),
});
console.log(`guard → ${guard.status} ${(await guard.text()).slice(0, 140)}`);

const catalog = await fetch(`${base}/api/skills`, { headers: H }).then((r) =>
  r.json(),
);
const workspace = await fetch(`${base}/api/workspaces/skills`, {
  headers: H,
}).then((r) => r.json());
console.log(
  `catalog=${(catalog.skills ?? []).length} user=${(catalog.skills ?? []).filter((s) => s.source === "user").length}`,
);
console.log(
  `workspace installed=${(workspace.skills ?? []).length} enabled=${(workspace.skills ?? []).filter((s) => s.enabled).length}`,
);
