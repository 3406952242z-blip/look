/** Smoke-test the commissions API: create, list, patch, delete. No image call. */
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
  authorization: `Bearer ${access_token}`,
  "content-type": "application/json",
};
const base = "http://127.0.0.1:8080";

const created = await fetch(`${base}/api/commissions`, {
  method: "POST",
  headers: H,
  body: JSON.stringify({
    name: "每周品牌海报",
    prompt: "极简品牌海报，大量留白，单一几何主视觉",
    cadence: "weekly",
    aspectRatio: "1:1",
  }),
});
const createdBody = await created.json();
console.log(
  "POST →",
  created.status,
  createdBody.commission?.name,
  createdBody.commission?.nextRunAt,
);
const id = createdBody.commission?.id;

const listed = await fetch(`${base}/api/commissions`, { headers: H }).then(
  (r) => r.json(),
);
console.log("GET →", listed.commissions?.length, "rows");

const patched = await fetch(`${base}/api/commissions/${id}`, {
  method: "PATCH",
  headers: H,
  body: JSON.stringify({ cadence: "daily", enabled: false }),
});
const patchedBody = await patched.json();
console.log(
  "PATCH →",
  patched.status,
  patchedBody.commission?.cadence,
  "enabled:",
  patchedBody.commission?.enabled,
);

// A DELETE with content-type: application/json and no body is a 400 from Fastify.
const removed = await fetch(`${base}/api/commissions/${id}`, {
  method: "DELETE",
  headers: { authorization: H.authorization },
});
console.log("DELETE →", removed.status);

const after = await fetch(`${base}/api/commissions`, { headers: H }).then((r) =>
  r.json(),
);
console.log("GET after →", after.commissions?.length, "rows");
