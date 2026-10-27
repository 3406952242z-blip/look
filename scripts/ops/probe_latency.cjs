// Baseline: how slow is direct Supabase REST from this machine?
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const url = (env.match(/^SUPABASE_URL=(.*)$/m) || [])[1].trim();
const key = (env.match(/^SUPABASE_ANON_KEY=(.*)$/m) || [])[1].trim();
console.log("host:", new URL(url).host);

(async () => {
  for (let i = 0; i < 3; i++) {
    const t = Date.now();
    try {
      const r = await fetch(url + "/rest/v1/", { headers: { apikey: key } });
      console.log(`try${i + 1}: ${r.status} in ${Date.now() - t}ms`);
    } catch (e) {
      console.log(`try${i + 1}: ERR ${e.message} in ${Date.now() - t}ms`);
    }
  }
  // storage roundtrip (what upload actually does)
  const t2 = Date.now();
  try {
    const r = await fetch(url + "/storage/v1/object/list/project-assets", {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: "", limit: 1 }),
    });
    console.log("storage list:", r.status, Date.now() - t2, "ms");
  } catch (e) {
    console.log("storage ERR:", e.message, Date.now() - t2, "ms");
  }
})();
