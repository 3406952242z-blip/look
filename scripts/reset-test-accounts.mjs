/** Set every test account to the password recorded in .env.local, then prove each login works. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const password = env.TEST_ACCOUNT_PASSWORD;
const accounts = ["test@loomic.dev", "demo@loomic.dev", "demo2@loomic.dev"];

// service role: find the user id, then set the password
const list = await (
  await fetch(`${SUPA}/auth/v1/admin/users?per_page=50`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
  })
).json();

for (const email of accounts) {
  const user = (list.users ?? []).find((u) => u.email === email);
  if (!user) {
    console.log(`MISSING ${email}`);
    continue;
  }
  const res = await fetch(`${SUPA}/auth/v1/admin/users/${user.id}`, {
    method: "PUT",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ password, email_confirm: true }),
  });
  console.log(`${res.ok ? "RESET" : "FAILED"} ${email}`);
}

// verify by logging in for real
for (const email of accounts) {
  const res = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    console.log(`LOGIN FAIL ${email} ${(await res.text()).slice(0, 80)}`);
    continue;
  }
  const { access_token } = await res.json();
  const H = {
    Authorization: `Bearer ${access_token}`,
    accept: "application/json",
  };
  const projects = await (
    await fetch("http://127.0.0.1:8080/api/projects", { headers: H })
  )
    .json()
    .catch(() => null);
  const count = (x, k) =>
    Array.isArray(x) ? x.length : Array.isArray(x?.[k]) ? x[k].length : "?";
  console.log(`LOGIN OK ${email} projects=${count(projects, "projects")}`);
}
