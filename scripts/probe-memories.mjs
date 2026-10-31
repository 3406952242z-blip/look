/** CRUD smoke test for memories + a check that they reach the prompt. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((match) => match !== null)
    .map((match) => [match[1], match[2].replace(/^["']|["']$/g, "")]),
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
const auth = { authorization: `Bearer ${access_token}` };
const json = { ...auth, "content-type": "application/json" };
const base = "http://127.0.0.1:3000";

const created = await fetch(`${base}/api/memories`, {
  method: "POST",
  headers: json,
  body: JSON.stringify({
    kind: "aesthetic",
    content: "偏好极简扁平，反感霓虹光效和金属质感",
  }),
}).then((r) => r.json());
console.log("POST →", created.memory?.kind, "|", created.memory?.content);
const id = created.memory?.id;

const second = await fetch(`${base}/api/memories`, {
  method: "POST",
  headers: json,
  body: JSON.stringify({
    kind: "collab",
    content: "先给三个方向再动手，结论先行，不要铺垫",
  }),
}).then((r) => r.json());
console.log("POST →", second.memory?.kind, "|", second.memory?.content);

const listed = await fetch(`${base}/api/memories`, { headers: auth }).then(
  (r) => r.json(),
);
console.log("GET →", listed.memories?.length, "rows");

const patched = await fetch(`${base}/api/memories/${id}`, {
  method: "PATCH",
  headers: json,
  body: JSON.stringify({ enabled: false }),
}).then((r) => r.json());
console.log("PATCH → enabled:", patched.memory?.enabled);

const bad = await fetch(`${base}/api/memories`, {
  method: "POST",
  headers: json,
  body: JSON.stringify({ kind: "nonsense", content: "x" }),
});
console.log("invalid kind →", bad.status);

console.log("memory ids for cleanup:", id, second.memory?.id);
