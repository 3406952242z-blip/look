// Verify the content tables are readable by a *logged-in* user (RLS gate),
// then delete the throwaway account. Prints counts only.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = `probe-${Date.now()}@test.loomic.com`;
const password = `Probe-${Math.random().toString(36).slice(2, 12)}-aA1`;

const admin = {
  apikey: SERVICE,
  Authorization: ["Bearer", SERVICE].join(" "),
  "Content-Type": "application/json",
};

// 1) create a throwaway confirmed user
const created = await fetch(`${SUPA}/auth/v1/admin/users`, {
  method: "POST",
  headers: admin,
  body: JSON.stringify({ email, password, email_confirm: true }),
  signal: AbortSignal.timeout(30000),
});
const createdBody = await created.json();
if (!created.ok)
  throw new Error(
    `create user ${created.status}: ${JSON.stringify(createdBody).slice(0, 200)}`,
  );
const userId = createdBody.id;
console.log("temp user created:", userId, "(will be deleted)");

try {
  // 2) sign in as that user (anon key + password grant)
  const tokenRes = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(30000),
  });
  const token = await tokenRes.json();
  if (!tokenRes.ok)
    throw new Error(
      `signin ${tokenRes.status}: ${JSON.stringify(token).slice(0, 200)}`,
    );
  console.log("signed in OK, role:", token.user?.role);

  const asUser = {
    apikey: ANON,
    Authorization: ["Bearer", token.access_token].join(" "),
  };
  const q = async (path) => {
    const r = await fetch(`${SUPA}/rest/v1/${path}`, {
      headers: { ...asUser, Prefer: "count=exact" },
      signal: AbortSignal.timeout(30000),
    });
    const rows = await r.json();
    return { status: r.status, rows: Array.isArray(rows) ? rows : [] };
  };

  for (const cat of [
    "packaging-design",
    "ecommerce-design",
    "branding-design",
  ]) {
    const { status, rows } = await q(
      `home_discovery_cases?select=id,cover_image_url&category_key=eq.${cat}`,
    );
    const withCover = rows.filter((r) => r.cover_image_url).length;
    console.log(
      `discovery ${cat.padEnd(18)} status=${status} rows=${rows.length} cover=${withCover}`,
    );
  }

  const ex = await q(
    "home_example_examples?select=id,category_key,title,input_mentions,image_urls&category_key=eq.design",
  );
  const bilingual = ex.rows.filter(
    (r) =>
      r.input_mentions &&
      !Array.isArray(r.input_mentions) &&
      r.input_mentions.prompt_zh,
  ).length;
  const ownAssets = ex.rows.filter((r) =>
    (r.image_urls || []).some((u) => String(u).includes("home-examples/")),
  ).length;
  console.log(
    `examples design       status=${ex.status} rows=${ex.rows.length} bilingual=${bilingual} own_asset=${ownAssets}`,
  );

  // 3) spot-check three public asset URLs
  const samples = (
    await q(
      "home_discovery_cases?select=cover_image_url&category_key=eq.packaging-design&limit=3",
    )
  ).rows.map((r) => r.cover_image_url);
  for (const url of samples) {
    const head = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(30000),
    });
    console.log("asset", head.status, url.split("/").pop());
  }
} finally {
  const del = await fetch(`${SUPA}/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    headers: admin,
    signal: AbortSignal.timeout(30000),
  });
  console.log("temp user deleted:", del.status);
}
