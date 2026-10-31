/** Remove probe commissions (including the row left with a data-URL blob). */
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
  prefer: "return=representation",
};

const keepName = process.argv[2] ?? null;
const rows = await fetch(
  `${rest}/design_commissions?select=id,name,last_image_url,run_count`,
  {
    headers: admin,
  },
).then((r) => r.json());

for (const row of rows) {
  const blob =
    typeof row.last_image_url === "string" &&
    row.last_image_url.startsWith("data:");
  const probe = row.name.startsWith("probe-") || row.name === "每周品牌海报";
  if (blob || (probe && row.name !== keepName)) {
    const res = await fetch(`${rest}/design_commissions?id=eq.${row.id}`, {
      method: "DELETE",
      headers: admin,
    });
    const deleted = res.ok ? await res.json() : [];
    console.log(
      `deleted ${row.name} (blob=${blob}, runs=${row.run_count}) → ${res.status} rows=${deleted.length}`,
    );
  } else {
    console.log(`kept ${row.name} (runs=${row.run_count})`);
  }
}

const after = await fetch(
  `${rest}/design_commissions?select=name,last_image_url`,
  {
    headers: admin,
  },
).then((r) => r.json());
console.log(
  "remaining:",
  after
    .map(
      (r) =>
        `${r.name}[${String(r.last_image_url).startsWith("data:") ? "blob" : "url"}]`,
    )
    .join(", ") || "(none)",
);
