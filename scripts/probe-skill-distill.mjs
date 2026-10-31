/** Find a session with enough turns to distil, then call the new endpoint once. */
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
const H = { authorization: `Bearer ${access_token}` };
const base = "http://127.0.0.1:8080";

// Sessions come from the chat API per canvas; collect across projects.
const projects =
  (await fetch(`${base}/api/projects`, { headers: H }).then((r) => r.json()))
    .projects ?? [];
const candidates = [];
for (const project of projects) {
  const canvasId = project.primaryCanvas?.id ?? project.canvases?.[0]?.id;
  if (!canvasId) continue;
  const sessions = await fetch(`${base}/api/canvases/${canvasId}/sessions`, {
    headers: H,
  })
    .then((r) => (r.ok ? r.json() : { sessions: [] }))
    .catch(() => ({ sessions: [] }));
  for (const session of sessions.sessions ?? []) {
    const messages = await fetch(
      `${base}/api/sessions/${session.id}/messages`,
      { headers: H },
    )
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .catch(() => ({ messages: [] }));
    const turns = (messages.messages ?? []).filter(
      (m) => m.role === "assistant",
    ).length;
    candidates.push({
      session: session.id,
      canvas: canvasId,
      project: project.name,
      turns,
    });
  }
}

candidates.sort((a, b) => b.turns - a.turns);
console.log("sessions:", JSON.stringify(candidates.slice(0, 5)));
const minTurns = Number(process.env.SKILL_DISTILL_MIN_TURNS ?? 2) || 2;
const target = candidates.find((c) => c.turns >= minTurns);
if (!target) {
  console.log(
    `no session has >= ${minTurns} assistant turns — nothing to distil`,
  );
  process.exit(0);
}

console.log(
  `distilling session ${target.session} (${target.turns} assistant turns, project "${target.project}")`,
);
const started = Date.now();
const res = await fetch(`${base}/api/skills/from-session`, {
  method: "POST",
  headers: { ...H, "content-type": "application/json" },
  body: JSON.stringify({ sessionId: target.session }),
});
const body = await res.json();
console.log(`status=${res.status} in ${Date.now() - started}ms`);
if (res.status !== 200) {
  console.log(JSON.stringify(body).slice(0, 400));
} else {
  console.log("model:", body.model, "| turns:", body.turns);
  console.log("name:", body.draft.name);
  console.log("category:", body.draft.category);
  console.log("description:", body.draft.description);
  console.log("--- skillContent ---");
  console.log(body.draft.skillContent.slice(0, 900));
}
