/** Inventory: what brand-kit and skill content actually exists right now, per workspace. */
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

async function one(table, query = "select=id") {
  const res = await fetch(`${SUPA}/rest/v1/${table}?${query}`, {
    headers: { ...H, Prefer: "count=exact", Range: "0-0" },
  });
  const range = res.headers.get("content-range") ?? "";
  const total = range.split("/")[1];
  return `${table}=${total ?? "?"}`;
}

const tables = [
  "brand_kits",
  "brand_kit_assets",
  "skills",
  "skill_files",
  "workspace_skills",
  "projects",
  "canvases",
  "discovery_examples",
  "discovery_categories",
];

const counts = [];
for (const t of tables) counts.push(await one(t));
console.log(counts.join("  "));

// brand kits per workspace, and asset breakdown per kit
const kits = await (
  await fetch(`${SUPA}/rest/v1/brand_kits?select=id,name,workspace_id`, {
    headers: H,
  })
).json();
if (Array.isArray(kits)) {
  console.log(`\nkits: ${kits.length}`);
  for (const k of kits.slice(0, 8)) {
    const assets = await (
      await fetch(
        `${SUPA}/rest/v1/brand_kit_assets?select=id,kind&kit_id=eq.${k.id}`,
        { headers: H },
      )
    ).json();
    const byKind = {};
    for (const a of Array.isArray(assets) ? assets : [])
      byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;
    console.log(
      ` - ${k.name ?? k.id}  assets=${Array.isArray(assets) ? assets.length : "?"}  ${JSON.stringify(byKind)}`,
    );
  }
}

// skills catalogue + how many files each has
const skills = await (
  await fetch(`${SUPA}/rest/v1/skills?select=id,name`, { headers: H })
).json();
if (Array.isArray(skills)) {
  console.log(`\nskills: ${skills.length}`);
  for (const s of skills.slice(0, 12)) {
    const files = await (
      await fetch(`${SUPA}/rest/v1/skill_files?select=id&skill_id=eq.${s.id}`, {
        headers: H,
        Prefer: "count=exact",
        Range: "0-0",
      })
    ).headers.get("content-range");
    console.log(` - ${s.name}  files=${files?.split("/")[1] ?? "?"}`);
  }
}
