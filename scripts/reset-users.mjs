// Wipe every app account + its data, keeping one test account.
//   node --env-file=.env.local scripts/reset-users.mjs            -> inventory only
//   node --env-file=.env.local scripts/reset-users.mjs --apply --keep=<email>
// Global content tables (home_*) are never touched. Prints masked emails only.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = ["Bearer", KEY].join(" ");
const H = {
  apikey: KEY,
  Authorization: AUTH,
  "Content-Type": "application/json",
};
const apply = process.argv.includes("--apply");
const keepArg = process.argv.find((a) => a.startsWith("--keep="));
const keep = keepArg ? keepArg.slice(7).toLowerCase() : null;
const mask = (e = "") => `${e.slice(0, 2)}***@${e.split("@")[1] ?? "?"}`;

// dependency order: children before parents
const TABLES = [
  "chat_messages",
  "agent_runs",
  "chat_sessions",
  "skill_files",
  "workspace_skills",
  "brand_kit_assets",
  "asset_objects",
  "subject_assets",
  "background_jobs",
  "canvases",
  "projects",
  "credit_transactions",
  "daily_credit_claims",
  "credit_balances",
  "payment_events",
  "subscriptions",
  "user_api_configs",
  "skills",
  "brand_kits",
  "workspace_members",
  "workspace_settings",
  "workspaces",
  "profiles",
];
const USER_COLS = ["created_by", "user_id", "owner_id", "author_id"];
const PARENT_COLS = [
  "session_id",
  "skill_id",
  "workspace_id",
  "project_id",
  "kit_id",
  "canvas_id",
  "asset_id",
];

const inspect = async (table) => {
  const r = await fetch(`${SUPA}/rest/v1/${table}?select=*&limit=1`, {
    headers: { ...H, Prefer: "count=exact", Range: "0-0" },
    signal: AbortSignal.timeout(30000),
  });
  const total = r.headers.get("content-range")?.split("/")[1] ?? "?";
  const body = await r.text();
  const rows = body.startsWith("[") ? JSON.parse(body) : [];
  let cols = Object.keys(rows[0] ?? {});
  if (!cols.length) {
    const probe = await fetch(`${SUPA}/rest/v1/${table}?select=*&limit=1`, {
      headers: H,
    });
    if (probe.ok) {
      const [row] = await probe.json().catch(() => [{}]);
      cols = Object.keys(row ?? {});
    }
  }
  return { status: r.status, total, cols };
};

const del = async (table, filter) => {
  if (!apply) return "dry";
  const r = await fetch(`${SUPA}/rest/v1/${table}?${filter}`, {
    method: "DELETE",
    headers: { ...H, Prefer: "return=minimal" },
    signal: AbortSignal.timeout(60000),
  });
  return r.ok ? "ok" : `${r.status} ${(await r.text()).slice(0, 100)}`;
};

const users = [];
for (let page = 1; ; page++) {
  const j = await (
    await fetch(`${SUPA}/auth/v1/admin/users?page=${page}&per_page=200`, {
      headers: H,
      signal: AbortSignal.timeout(30000),
    })
  ).json();
  const batch = j.users ?? [];
  users.push(...batch);
  if (batch.length < 200) break;
}
const targets = users.filter(
  (u) => !keep || (u.email || "").toLowerCase() !== keep,
);
console.log(
  `账号 ${users.length} 个 | 保留 ${keep ?? "(无)"} | 待清理 ${targets.length} 个`,
);
for (const u of users)
  console.log(
    `  ${targets.includes(u) ? "DEL " : "KEEP"} ${mask(u.email)}  ${u.id.slice(0, 8)}`,
  );

const ids = targets.map((u) => u.id);
const list = `(${ids.join(",")})`;

console.log("\n按用户清理（子表先行）：");
for (const t of TABLES) {
  const { status, total, cols } = await inspect(t);
  if (status !== 200 && status !== 206) {
    console.log(`  ${t.padEnd(22)} skip (${status})`);
    continue;
  }
  const col = USER_COLS.find((c) => cols.includes(c));
  if (!col) {
    console.log(
      `  ${t.padEnd(22)} rows=${String(total).padStart(3)}  (no user col; parent col: ${PARENT_COLS.find((c) => cols.includes(c)) ?? "none"})`,
    );
    continue;
  }
  console.log(
    `  ${t.padEnd(22)} rows=${String(total).padStart(3)}  by ${col} -> ${await del(t, `${col}=in.${list}`)}`,
  );
}

console.log("\n按父表清理孤儿行：");
const remaining = async (table, col = "id", filter = "") => {
  const r = await fetch(
    `${SUPA}/rest/v1/${table}?select=${col}${filter ? `&${filter}` : ""}&limit=5000`,
    { headers: H },
  );
  return r.ok ? (await r.json()).map((x) => x[col]) : [];
};
const notIn = (col, vals) =>
  vals.length ? `${col}=not.in.(${vals.join(",")})` : `${col}=not.is.null`;

// sessions -> messages / runs
const sessions = await remaining("chat_sessions");
for (const [child, col] of [
  ["chat_messages", "session_id"],
  ["agent_runs", "session_id"],
])
  console.log(
    `  ${child.padEnd(22)} 保留会话=${sessions.length} -> ${await del(child, notIn(col, sessions))}`,
  );

// skills -> files / workspace_skills
const skills = await remaining("skills");
for (const col of ["skill_id"]) {
  console.log(
    `  skill_files           保留技能=${skills.length} -> ${await del("skill_files", notIn(col, skills))}`,
  );
  console.log(
    `  workspace_skills      保留技能=${skills.length} -> ${await del("workspace_skills", notIn(col, skills))}`,
  );
}

// brand kits -> assets
const kits = await remaining("brand_kits");
console.log(
  `  brand_kit_assets      保留套装=${kits.length} -> ${await del("brand_kit_assets", notIn("kit_id", kits))}`,
);

// workspaces: ownership comes from the members that survived
const wsIds = await remaining("workspace_members", "workspace_id");
for (const t of [
  "workspace_settings",
  "credit_balances",
  "daily_credit_claims",
  "subscriptions",
]) {
  console.log(
    `  ${t.padEnd(22)} 保留工作区=${wsIds.length} -> ${await del(t, notIn("workspace_id", wsIds))}`,
  );
}
console.log(
  `  workspaces             保留=${wsIds.length} -> ${await del("workspaces", notIn("id", wsIds))}`,
);

// profiles whose auth user is going away
console.log(
  `  profiles               待删用户=${ids.length} -> ${await del("profiles", `id=in.${list}`)}`,
);

console.log("\n删除账号：");
let okCount = 0;
const failed = [];
for (const u of targets) {
  if (!apply) continue;
  const r = await fetch(`${SUPA}/auth/v1/admin/users/${u.id}`, {
    method: "DELETE",
    headers: H,
    signal: AbortSignal.timeout(30000),
  });
  if (r.ok) okCount++;
  else
    failed.push(
      `${mask(u.email)}: ${r.status} ${(await r.text()).slice(0, 140)}`,
    );
}
if (apply) {
  console.log(`  成功 ${okCount}/${targets.length}`);
  for (const f of failed) console.log(`  x ${f}`);
}

console.log(
  `\nemail_verification_codes -> ${await del("email_verification_codes", "email=not.is.null")}`,
);

const after = await (
  await fetch(`${SUPA}/auth/v1/admin/users?per_page=200`, { headers: H })
).json();
const rest = after.users ?? [];
console.log(
  `剩余账号 ${rest.length} 个: ${rest.map((u) => mask(u.email)).join(", ") || "(空)"}`,
);
for (const t of ["profiles", "workspaces", "projects", "chat_sessions"]) {
  const { total } = await inspect(t);
  console.log(`  ${t.padEnd(14)} ${total}`);
}
