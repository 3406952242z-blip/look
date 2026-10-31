// Cross-account isolation probe: login as starter (NOT the owner of most
// data) and list projects/canvases it can see.
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const REF = "tkzsqxtxjncjeenwoyrv";
const ANON = pick("SUPABASE_ANON_KEY") || pick("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const S = pick("SUPABASE_SERVICE_ROLE_KEY");

async function login(email, password) {
  const r = await fetch(
    `https://${REF}.supabase.co/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    },
  );
  const j = await r.json();
  if (!r.ok)
    throw new Error(`login ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
}

(async () => {
  // Which users exist? (service key)
  const users = await (
    await fetch(`https://${REF}.supabase.co/auth/v1/admin/users`, {
      headers: { apikey: S, Authorization: ["Bearer", S].join(" ") },
    })
  ).json();
  console.log("users:", (users.users || []).map((u) => u.email).join(", "));

  for (const email of ["starter@test.loomic.com", "pro@test.loomic.com"]) {
    try {
      const sess = await login(email, "opensourceloomic");
      const H = {
        apikey: ANON,
        Authorization: ["Bearer", sess.access_token].join(" "),
      };
      // direct table reads as this user
      const proj = await fetch(
        `https://${REF}.supabase.co/rest/v1/projects?select=id,name,workspace_id`,
        { headers: H },
      );
      const prows = await proj.json();
      console.log(
        `\n[${email}] projects:`,
        proj.status,
        JSON.stringify(prows).slice(0, 400),
      );
      const cv = await fetch(
        `https://${REF}.supabase.co/rest/v1/canvases?select=id,name,project_id&limit=10`,
        { headers: H },
      );
      const crows = await cv.json();
      console.log(
        `[${email}] canvases:`,
        cv.status,
        JSON.stringify(crows).slice(0, 400),
      );
      const msg = await fetch(
        `https://${REF}.supabase.co/rest/v1/chat_messages?select=id&limit=5`,
        { headers: H },
      );
      const mrows = await msg.json();
      console.log(
        `[${email}] chat_messages:`,
        msg.status,
        JSON.stringify(mrows).slice(0, 200),
      );
    } catch (e) {
      console.log(`\n[${email}] ERR ${e.message}`);
    }
  }
})();
