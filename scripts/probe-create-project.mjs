/** Create a project exactly like the home page does, and print the server's answer. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const login = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: {
      apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: "test@loomic.dev",
      password: env.TEST_ACCOUNT_PASSWORD,
    }),
  },
);
const { access_token } = await login.json();
const H = {
  Authorization: `Bearer ${access_token}`,
  "content-type": "application/json",
};

const res = await fetch("http://127.0.0.1:8080/api/projects", {
  method: "POST",
  headers: H,
  body: JSON.stringify({ name: `probe-${Date.now()}` }),
});
const text = await res.text();
console.log("POST /api/projects →", res.status);
console.log("body:", text.slice(0, 600));

// 也看看列表接口是否正常
const list = await fetch("http://127.0.0.1:8080/api/projects", { headers: H });
const listBody = await list.text();
console.log("\nGET /api/projects →", list.status, "len", listBody.length);
try {
  const parsed = JSON.parse(listBody);
  const rows = parsed.projects ?? [];
  console.log(
    "projects:",
    rows.length,
    rows.slice(0, 3).map((p) => p.name ?? p.title),
  );
} catch {
  console.log("not json:", listBody.slice(0, 200));
}
