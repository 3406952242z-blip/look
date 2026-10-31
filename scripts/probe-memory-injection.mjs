/**
 * Proves memory reaches the prompt: one real agent run, ask it what it remembers.
 * Cheap: text only, no image generation.
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((match) => match !== null)
    .map((match) => [match[1], match[2].replace(/^["']|["']$/g, "")]),
);

const canvasId = process.argv[2] ?? "af49bef8-38ca-4259-8a0f-439ae0c4c7b3";
const base = "http://127.0.0.1:3002";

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

const session = await fetch(`${base}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  headers: H,
  body: JSON.stringify({ title: "memory probe" }),
}).then((r) => r.json());
const sessionId = session.session?.id ?? session.id;
console.log("session:", sessionId);

const run = await fetch(`${base}/api/agent/runs`, {
  method: "POST",
  headers: { ...H, accept: "text/event-stream" },
  body: JSON.stringify({
    sessionId,
    conversationId: crypto.randomUUID(),
    canvasId,
    prompt: "你记得关于我的什么？只列出来，不要展开。",
    accessToken: access_token,
  }),
});
console.log("run status:", run.status);

let text = "";
const reader = run.body.getReader();
const decoder = new TextDecoder();
const deadline = Date.now() + 120_000;
while (Date.now() < deadline) {
  const { done, value } = await reader.read();
  if (done) break;
  text += decoder.decode(value, { stream: true });
  if (text.length > 60_000) break;
}

// Pull out assistant text chunks from the SSE stream.
const chunks = [
  ...text.matchAll(
    /"type":"(?:text|text-delta|content_block_delta)"[^}]*"text":"((?:[^"\\]|\\.)*)"/g,
  ),
].map((m) => m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"'));
const joined = chunks.join("");
console.log("--- assistant ---");
console.log((joined || text).slice(0, 1200));
