/**
 * Backfill slugs that the old generator collapsed to "" — Chinese-only skill names
 * produced an empty slug, which breaks the skills list contract.
 * Idempotent: only touches rows whose slug is empty or shorter than 2 chars.
 */
import { createHash } from "node:crypto";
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
};

const rows = await fetch(`${rest}/skills?select=id,name,slug`, {
  headers: admin,
}).then((r) => r.json());

const broken = rows.filter((row) => !row.slug || row.slug.length < 2);
console.log(`skills=${rows.length} broken=${broken.length}`);

for (const row of broken) {
  const slug = `skill-${createHash("sha1").update(row.name.trim()).digest("hex").slice(0, 10)}`;
  const res = await fetch(`${rest}/skills?id=eq.${row.id}`, {
    method: "PATCH",
    headers: {
      ...admin,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({ slug }),
  });
  console.log(`${res.status} ${row.name} → ${slug}`);
}

const after = await fetch(`${rest}/skills?select=name,slug`, {
  headers: admin,
}).then((r) => r.json());
console.log(
  "all slugs:",
  after.map((row) => `${row.name}=${row.slug}`).join(", "),
);
