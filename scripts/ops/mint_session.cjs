// mint_session.cjs — mint a fresh Supabase browser session for a test account
// and print it as JSON. Inject into the browser with:
//   localStorage.setItem('sb-tkzsqxtxjncjeenwoyrv-auth-token', <json string>)
// Usage: node scripts/ops/mint_session.cjs [email] [password]
const fs = require("fs");
const path = require("path");
const env = fs.readFileSync(path.join(__dirname, "../../.env.local"), "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();

const REF = pick("SUPABASE_PROJECT_ID") || "tkzsqxtxjncjeenwoyrv";
const ANON = pick("NEXT_PUBLIC_SUPABASE_ANON_KEY") || pick("SUPABASE_ANON_KEY");
const email = process.argv[2] || "free@test.loomic.com";
const password = process.argv[3] || "opensourceloomic";

(async () => {
  const r = await fetch(
    `https://${REF}.supabase.co/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    },
  );
  const j = await r.json();
  if (!r.ok) {
    console.error("login failed:", r.status, JSON.stringify(j).slice(0, 200));
    process.exit(1);
  }
  // shape matches what @supabase/auth-js stores client-side
  const session = {
    access_token: j.access_token,
    token_type: j.token_type,
    expires_in: j.expires_in,
    expires_at: Math.floor(Date.now() / 1000) + j.expires_in,
    refresh_token: j.refresh_token,
    user: j.user,
  };
  console.log(JSON.stringify(session));
})();
