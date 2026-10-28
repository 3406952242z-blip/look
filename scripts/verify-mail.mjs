// End-to-end check of the email verification-code flow.
//   1) POST /api/auth/send-code to the configured sender's own mailbox (real mail, no bounce)
//   2) confirm the code row landed in email_verification_codes
//   3) confirm the 60s rate limit answers 429
//   4) exercise /api/auth/signup with a synthetic code + throwaway address, then clean up
// Prints no credentials; the sender address is masked to its domain.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = ["Bearer", KEY].join(" ");
const API = "http://127.0.0.1:8080";
const self = process.env.SMTP_USER;
const mask = (addr = "") =>
  `${addr.slice(0, 2)}***@${addr.split("@")[1] ?? "?"}`;

const db = async (path, init = {}) => {
  const res = await fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: KEY,
      Authorization: AUTH,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

console.log(`sender/mailbox: ${mask(self)}`);
console.log(
  `SMTP host: ${process.env.SMTP_HOST}  port: ${process.env.SMTP_PORT || "(default 587)"}  from: ${process.env.SMTP_FROM ? "set" : "default"}`,
);

// 1) real send through the running API (uses smtp-pool.ts)
const t0 = Date.now();
const send1 = await fetch(`${API}/api/auth/send-code`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: self }),
  signal: AbortSignal.timeout(120000),
});
const body1 = await send1.text();
console.log(
  `\n[1] send-code -> ${send1.status} in ${Date.now() - t0}ms  body=${body1.slice(0, 200)}`,
);

// 2) the code must exist server-side
const rows = await db(
  `email_verification_codes?select=email,code,expires_at,attempts,created_at&email=eq.${encodeURIComponent(self)}&order=created_at.desc&limit=1`,
);
const latest = rows.body?.[0];
console.log(
  `[2] db row -> ${rows.status} ${latest ? `code=${latest.code} expires_in=${Math.round((new Date(latest.expires_at) - Date.now()) / 60000)}min attempts=${latest.attempts}` : "NONE"}`,
);

// 3) immediate resend must be throttled
const send2 = await fetch(`${API}/api/auth/send-code`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: self }),
  signal: AbortSignal.timeout(60000),
});
console.log(
  `[3] immediate resend -> ${send2.status} ${(await send2.text()).slice(0, 120)}`,
);

// 4) signup path with a synthetic code (no mail sent to a bogus domain)
const probe = `probe-${Date.now()}@test.loomic.com`;
const code = String(Math.floor(100000 + Math.random() * 900000));
await db("email_verification_codes", {
  method: "POST",
  headers: { Prefer: "return=minimal" },
  body: JSON.stringify([
    {
      email: probe,
      code,
      expires_at: new Date(Date.now() + 6e5).toISOString(),
    },
  ]),
});
const wrong = await fetch(`${API}/api/auth/signup`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: probe,
    password: "Probe-pass-123",
    code: "000000",
  }),
  signal: AbortSignal.timeout(60000),
});
console.log(
  `[4a] signup with WRONG code -> ${wrong.status} ${(await wrong.text()).slice(0, 120)}`,
);
const right = await fetch(`${API}/api/auth/signup`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: probe, password: "Probe-pass-123", code }),
  signal: AbortSignal.timeout(60000),
});
console.log(
  `[4b] signup with correct code -> ${right.status} ${(await right.text()).slice(0, 120)}`,
);

// cleanup: delete the throwaway user + its code rows
const users = await fetch(`${SUPA}/auth/v1/admin/users?page=1&per_page=200`, {
  headers: { apikey: KEY, Authorization: AUTH },
  signal: AbortSignal.timeout(30000),
}).then((r) => r.json());
const created = (users.users ?? []).find((u) => u.email === probe);
if (created) {
  const del = await fetch(`${SUPA}/auth/v1/admin/users/${created.id}`, {
    method: "DELETE",
    headers: { apikey: KEY, Authorization: AUTH },
    signal: AbortSignal.timeout(30000),
  });
  console.log(`[5] cleanup user ${probe} -> ${del.status}`);
}
await db(`email_verification_codes?email=eq.${encodeURIComponent(probe)}`, {
  method: "DELETE",
});
console.log("[5] probe rows deleted");
