/**
 * Remove the throwaway skills created while testing save-as-skill, plus their
 * workspace installs. Uses the service role because the rows were created by the
 * test user and RLS would otherwise hide their install records.
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const rest = `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`;
const admin = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  prefer: "return=minimal",
};

const isTestSkill = (name) =>
  name === "probe-x" || name.startsWith("牛皮纸面包袋");

const rows = await fetch(`${rest}/skills?select=id,name,source`, {
  headers: admin,
}).then((r) => r.json());
const targets = rows.filter(
  (row) => row.source === "user" && isTestSkill(row.name),
);
console.log(
  `skills=${rows.length} targets=${targets.map((t) => t.name).join(" | ") || "(none)"}`,
);

for (const row of targets) {
  const installs = await fetch(
    `${rest}/workspace_skills?skill_id=eq.${row.id}`,
    {
      method: "DELETE",
      headers: admin,
    },
  );
  const skill = await fetch(`${rest}/skills?id=eq.${row.id}`, {
    method: "DELETE",
    headers: admin,
  });
  console.log(
    `  ${row.name}: installs=${installs.status} skill=${skill.status}`,
  );
}

const after = await fetch(`${rest}/skills?select=name,source`, {
  headers: admin,
}).then((r) => r.json());
const installs = await fetch(`${rest}/workspace_skills?select=skill_id`, {
  headers: admin,
}).then((r) => r.json());
console.log(
  `skills now: ${after.length} (user: ${after.filter((r) => r.source === "user").length})`,
);
console.log(`workspace_skills rows now: ${installs.length}`);
