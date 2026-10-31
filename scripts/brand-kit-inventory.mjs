/** Per-brand-kit asset breakdown — does each kit have the 9 colours / 7 fonts / 4 logos it should? */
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

const get = async (path) => {
  const res = await fetch(`${SUPA}/rest/v1/${path}`, { headers: H });
  const json = await res.json();
  if (!res.ok) console.log("ERR", path, JSON.stringify(json).slice(0, 160));
  return json;
};

const kits = await get("brand_kits?select=id,name,workspace_id");
console.log(`brand_kits: ${Array.isArray(kits) ? kits.length : "error"}`);
if (!Array.isArray(kits)) process.exit(1);

for (const k of kits) {
  const assets = await get(`brand_kit_assets?select=kind&kit_id=eq.${k.id}`);
  const by = {};
  for (const a of Array.isArray(assets) ? assets : [])
    by[a.kind] = (by[a.kind] ?? 0) + 1;
  const total = Array.isArray(assets) ? assets.length : 0;
  const flag = total >= 18 ? "ok" : "THIN";
  console.log(
    `${flag.padEnd(5)} ${(k.name ?? k.id).slice(0, 22).padEnd(24)} total=${String(total).padStart(3)}  ${JSON.stringify(by)}`,
  );
}
