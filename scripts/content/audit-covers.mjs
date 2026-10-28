// Audit every discovery cover URL: sample first, middle and last of each category.
import { existsSync } from "node:fs";

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const res = await fetch(
  `${SUPA}/rest/v1/home_discovery_cases?select=id,category_key,cover_image_url&order=category_key,sort_order&limit=2000`,
  {
    headers: { apikey: KEY, Authorization: ["Bearer", KEY].join(" ") },
    signal: AbortSignal.timeout(30000),
  },
);
const rows = await res.json();
const byCat = new Map();
for (const r of rows) {
  if (!byCat.has(r.category_key)) byCat.set(r.category_key, []);
  byCat.get(r.category_key).push(r);
}
let bad = 0;
let checked = 0;
for (const [cat, list] of [...byCat.entries()].sort()) {
  const picks = [
    list[0],
    list[Math.floor(list.length / 2)],
    list[list.length - 1],
  ].filter(Boolean);
  const results = [];
  for (const row of picks) {
    if (!row.cover_image_url) {
      results.push("MISSING");
      bad++;
      continue;
    }
    // Repo-relative legacy paths are served by the web app; treat them as OK
    // only when the file exists in apps/web/public.
    const local = row.cover_image_url.startsWith("/")
      ? new URL(`../../apps/web/public${row.cover_image_url}`, import.meta.url)
      : null;
    const r = local
      ? { status: existsSync(local) ? 200 : 404 }
      : await fetch(row.cover_image_url, {
          method: "GET",
          signal: AbortSignal.timeout(30000),
        });
    checked++;
    if (r.status !== 200) bad++;
    results.push(String(r.status));
  }
  const missing = list.filter((r) => !r.cover_image_url).length;
  console.log(
    `${cat.padEnd(20)} cases=${String(list.length).padStart(2)} missing_cover=${missing} sampled=[${results.join(",")}]`,
  );
}
console.log(`sampled=${checked} bad=${bad} total_cases=${rows.length}`);
