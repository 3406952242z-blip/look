import { createClient } from "@supabase/supabase-js";
const SERVER = "http://127.0.0.1:3002";
const anon = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { persistSession: false } },
);
const { data: auth, error } = await anon.auth.signInWithPassword({
  email: process.env.TEST_ACCOUNT_EMAIL,
  password: process.env.TEST_ACCOUNT_PASSWORD,
});
if (error) {
  console.log("auth fail", error.message);
  process.exit(1);
}
const H = {
  Authorization: `Bearer ${auth.session.access_token}`,
  "Content-Type": "application/json",
};

async function importOnce(url) {
  const r = await fetch(SERVER + "/api/skills/import", {
    method: "POST",
    headers: H,
    body: JSON.stringify({ url }),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

const maxAttempts = Number(process.env.ATTEMPTS ?? 6);
const urls = process.argv.slice(2);
const results = [];
for (const url of urls) {
  let row = { url, status: null, name: null, files: 0, attempts: 0 };
  for (let a = 1; a <= maxAttempts; a++) {
    const t = Date.now();
    const { status, j } = await importOnce(url);
    row.attempts = a;
    row.status = status;
    const label = url.replace("https://github.com/", "");
    console.log(
      `  try${a} ${status} ${Date.now() - t}ms ${label} ${j?.skill?.name ?? j?.error?.message ?? ""}`,
    );
    if (status === 201) {
      row.name = j.skill.name;
      row.files = j.skill.files?.length ?? 0;
      break;
    }
    if (status === 409) {
      row.name = "(exists)";
      break;
    }
    await new Promise((res) => setTimeout(res, 2500));
  }
  results.push(row);
}
console.log("\nSUMMARY");
for (const r of results)
  console.log(
    `${r.status} attempts=${r.attempts} ${r.name ?? ""} files=${r.files} ${r.url}`,
  );
