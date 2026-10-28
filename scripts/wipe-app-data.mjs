// Empty every user-data table (children first), then delete the remaining auth
// accounts. Content tables (home_*) are never touched.
//   node --env-file=.env.local scripts/wipe-app-data.mjs            -> dry
//   node --env-file=.env.local scripts/wipe-app-data.mjs --apply
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = {
  apikey: KEY,
  Authorization: ["Bearer", KEY].join(" "),
  "Content-Type": "application/json",
};
const apply = process.argv.includes("--apply");

const ORDER = [
  "chat_messages",
  "agent_runs",
  "chat_sessions",
  "skill_files",
  "workspace_skills",
  "brand_kit_assets",
  "brand_kits",
  "asset_objects",
  "subject_assets",
  "credit_transactions",
  "background_jobs",
  "canvases",
  "projects",
  "daily_credit_claims",
  "credit_balances",
  "subscriptions",
  "payment_events",
  "workspace_settings",
  "workspace_members",
  "workspaces",
  "profiles",
  "skills",
  "user_api_configs",
];

const info = async (t) => {
  const r = await fetch(`${SUPA}/rest/v1/${t}?select=*&limit=1`, {
    headers: { ...H, Prefer: "count=exact", Range: "0-0" },
    signal: AbortSignal.timeout(30000),
  });
  const total = r.headers.get("content-range")?.split("/")[1] ?? "?";
  const body = await r.text();
  const rows = body.startsWith("[") ? JSON.parse(body) : [];
  return { status: r.status, total, cols: Object.keys(rows[0] ?? {}) };
};

for (const t of ORDER) {
  const { status, total, cols } = await info(t);
  if (status !== 200 && status !== 206) {
    console.log(`  ${t.padEnd(20)} skip (${status})`);
    continue;
  }
  if (total === "0") {
    console.log(`  ${t.padEnd(20)} empty`);
    continue;
  }
  const col = cols.includes("id") ? "id" : cols[0];
  if (!apply) {
    console.log(`  ${t.padEnd(20)} rows=${total} (dry)`);
    continue;
  }
  const r = await fetch(`${SUPA}/rest/v1/${t}?${col}=not.is.null`, {
    method: "DELETE",
    headers: { ...H, Prefer: "return=minimal" },
    signal: AbortSignal.timeout(60000),
  });
  const left = await info(t);
  console.log(
    `  ${t.padEnd(20)} ${total} -> ${r.ok ? "ok" : `${r.status} ${(await r.text()).slice(0, 90)}`} left=${left.total}`,
  );
}

// remaining accounts
const users =
  (
    await (
      await fetch(`${SUPA}/auth/v1/admin/users?per_page=200`, { headers: H })
    ).json()
  ).users ?? [];
const mask = (e = "") => `${e.slice(0, 2)}***@${e.split("@")[1] ?? "?"}`;
console.log(
  `\n剩余账号 ${users.length}: ${users.map((u) => mask(u.email)).join(", ") || "(空)"}`,
);
for (const u of users) {
  if (!apply) {
    console.log(`  ${mask(u.email)} (dry)`);
    continue;
  }
  const r = await fetch(`${SUPA}/auth/v1/admin/users/${u.id}`, {
    method: "DELETE",
    headers: H,
  });
  console.log(`  delete ${mask(u.email)} -> ${r.status}`);
}
const after =
  (
    await (
      await fetch(`${SUPA}/auth/v1/admin/users?per_page=200`, { headers: H })
    ).json()
  ).users ?? [];
console.log(`清理后账号数: ${after.length}`);
