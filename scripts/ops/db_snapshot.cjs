// Full-DB JSON snapshot (read-only) -> deliverables bucket
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const S = pick("SUPABASE_SERVICE_ROLE_KEY");
const REF = "tkzsqxtxjncjeenwoyrv";
const H = { apikey: S, Authorization: ["Bearer", S].join(" ") };
const B = `https://${REF}.supabase.co/rest/v1`;

const TABLES = [
  "workspaces",
  "workspace_members",
  "projects",
  "canvases",
  "chat_sessions",
  "chat_messages",
  "agent_runs",
  "background_jobs",
  "brand_kits",
  "brand_kit_assets",
  "skills",
  "skill_files",
  "workspace_skills",
  "user_api_configs",
  "credit_balances",
  "credit_transactions",
  "daily_credit_claims",
  "subscriptions",
  "payment_events",
  "profiles",
  "asset_objects",
  "subject_assets",
  "home_example_categories",
  "home_example_examples",
  "home_discovery_categories",
  "home_discovery_cases",
  "email_verification_codes",
];

(async () => {
  const snapshot = {
    meta: {
      project: REF,
      takenAt: new Date().toISOString(),
      note: "read-only full-table dump; restore via REST insert or SQL",
    },
    tables: {},
  };
  for (const t of TABLES) {
    try {
      const r = await fetch(`${B}/${t}?select=*&limit=10000`, { headers: H });
      if (!r.ok) {
        snapshot.tables[t] = { error: r.status };
        continue;
      }
      const rows = await r.json();
      snapshot.tables[t] = {
        rows: Array.isArray(rows) ? rows.length : 0,
        data: rows,
      };
      console.log(`${t}: ${snapshot.tables[t].rows}`);
    } catch (e) {
      snapshot.tables[t] = { error: e.message };
    }
  }
  const json = JSON.stringify(snapshot, null, 1);
  fs.writeFileSync(
    "C:/Users/ZGC/AppData/Local/hermes/cache/scratch/db-snapshot.json",
    json,
  );
  console.log("snapshot size:", (json.length / 1024).toFixed(0), "KB");
  const crypto = require("crypto");
  console.log(
    "sha256:",
    crypto.createHash("sha256").update(json).digest("hex"),
  );
  const up = await fetch(
    `https://${REF}.supabase.co/storage/v1/object/deliverables/db-snapshot-2026-10-27.json`,
    {
      method: "POST",
      headers: {
        apikey: S,
        Authorization: ["Bearer", S].join(" "),
        "Content-Type": "application/json",
        "x-upsert": "true",
      },
      body: json,
      signal: AbortSignal.timeout(120000),
    },
  );
  console.log("upload:", up.status);
})();
