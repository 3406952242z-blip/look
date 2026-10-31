/** Which workspaces have which skills installed — and fill the gaps. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const H = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
};
const DRY = process.argv.includes("--dry");

const get = async (path) =>
  (await fetch(`${SUPA}/rest/v1/${path}`, { headers: H })).json();

const skills = await get("skills?select=id,name");
const workspaces = await get("workspaces?select=id,name,owner_user_id");
const installed = await get(
  "workspace_skills?select=workspace_id,skill_id,enabled",
);

console.log(
  `skills=${skills.length} workspaces=${workspaces.length} installedRows=${installed.length}`,
);

const have = new Set(installed.map((r) => `${r.workspace_id}:${r.skill_id}`));
for (const ws of workspaces) {
  const mine = installed.filter((r) => r.workspace_id === ws.id).length;
  console.log(
    `  ${(ws.name ?? ws.id).slice(0, 26).padEnd(28)} installed=${mine}/${skills.length}`,
  );
}

const missing = [];
for (const ws of workspaces) {
  for (const s of skills) {
    if (!have.has(`${ws.id}:${s.id}`)) {
      missing.push({ workspace_id: ws.id, skill_id: s.id, enabled: true });
    }
  }
}

if (missing.length === 0) {
  console.log("nothing missing");
  process.exit(0);
}

console.log(`\nmissing rows: ${missing.length}${DRY ? " (dry)" : ""}`);
if (!DRY) {
  const res = await fetch(`${SUPA}/rest/v1/workspace_skills`, {
    method: "POST",
    headers: {
      ...H,
      "content-type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(
      missing.map((m) => ({
        workspace_id: m.workspace_id,
        skill_id: m.skill_id,
        enabled: m.enabled,
      })),
    ),
  });
  console.log(
    res.ok
      ? `inserted ${missing.length}`
      : `insert failed ${res.status} ${(await res.text()).slice(0, 160)}`,
  );
}

// re-read to prove it landed
const after = await get("workspace_skills?select=workspace_id,skill_id");
console.log(`\nafter: rows=${after.length}`);
for (const ws of workspaces) {
  console.log(
    `  ${(ws.name ?? ws.id).slice(0, 26).padEnd(28)} ${after.filter((r) => r.workspace_id === ws.id).length}/${skills.length}`,
  );
}
