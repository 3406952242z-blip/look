/**
 * Mint a session for the local test account so the browser can be driven while signed in,
 * without ever typing a password into a page or a form field.
 *
 * Writes the session JSON to a file under the scratch dir and prints only its shape.
 */
import { readFileSync, writeFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const response = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email: "test@loomic.dev", password: env.TEST_ACCOUNT_PASSWORD }),
  },
);

const body = await response.json();
if (!response.ok || !body.access_token) {
  console.error("mint failed:", response.status, JSON.stringify(body).slice(0, 200));
  process.exit(1);
}

const projectRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const storageKey = `sb-${projectRef}-auth-token`;
const session = {
  access_token: body.access_token,
  token_type: body.token_type,
  expires_in: body.expires_in,
  expires_at: body.expires_at,
  refresh_token: body.refresh_token,
  user: body.user,
};

const out = process.env.TMPDIR ?? ".";
writeFileSync(`${out}/loomic-test-session.json`, JSON.stringify({ storageKey, session }, null, 2));
console.log("minted for", body.user?.email, "| key:", storageKey, "| expires_in:", body.expires_in);
console.log("session file:", `${out}/loomic-test-session.json`);