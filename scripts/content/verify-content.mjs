// Final content verification: per-category row counts, bilingual coverage and
// whether media points at our own bucket. Prints a table + totals.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = ["Bearer", KEY].join(" ");

async function rest(path) {
  const res = await fetch(`${SUPA}/rest/v1/${path}`, {
    headers: { apikey: KEY, Authorization: AUTH },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok)
    throw new Error(
      `${res.status} ${path}: ${(await res.text()).slice(0, 160)}`,
    );
  return res.json();
}

const discCats = await rest(
  "home_discovery_categories?select=key,label,sort_order&order=sort_order",
);
const discCases = await rest(
  "home_discovery_cases?select=id,category_key,cover_image_url&limit=2000",
);
console.log("== 灵感发现 ==");
let dcTotal = 0;
let dcMissing = 0;
for (const c of discCats) {
  const rows = discCases.filter((r) => r.category_key === c.key);
  const missing = rows.filter((r) => !r.cover_image_url).length;
  dcTotal += rows.length;
  dcMissing += missing;
  console.log(
    `${c.label.padEnd(8)} ${c.key.padEnd(20)} cases=${String(rows.length).padStart(2)} missing_cover=${missing}`,
  );
}

const exCats = await rest(
  "home_example_categories?select=key,label,sort_order&order=sort_order",
);
const exRows = await rest(
  "home_example_examples?select=id,category_key,input_mentions,image_urls&limit=2000",
);
console.log("\n== 示例区 ==");
let exTotal = 0;
let exBilingual = 0;
for (const c of exCats) {
  const rows = exRows.filter((r) => r.category_key === c.key);
  const bilingual = rows.filter(
    (r) =>
      r.input_mentions &&
      !Array.isArray(r.input_mentions) &&
      r.input_mentions.prompt_zh,
  ).length;
  const own = rows.filter((r) =>
    (r.image_urls || []).some((u) => String(u).includes("home-examples/")),
  ).length;
  exTotal += rows.length;
  exBilingual += bilingual;
  console.log(
    `${c.label.padEnd(8)} ${c.key.padEnd(16)} rows=${String(rows.length).padStart(2)} bilingual=${String(bilingual).padStart(2)} new_asset=${own}`,
  );
}
console.log(
  `\nTOTAL 灵感发现 cases=${dcTotal} (missing_cover=${dcMissing}) · 示例区 rows=${exTotal} (bilingual=${exBilingual})`,
);
