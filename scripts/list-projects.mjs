/**
 * List every project in the test workspace with enough evidence to decide what is
 * mine to delete: the name, when it was made, and how many elements its canvas has.
 * Nothing is removed until --apply is passed with explicit ids.
 */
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
const base = "http://127.0.0.1:8080";

const list = await fetch(`${base}/api/projects`, { headers: H }).then((r) =>
  r.json(),
);
const projects = list.projects ?? [];

const rows = [];
for (const project of projects) {
  const canvasId =
    project.primaryCanvas?.id ?? project.canvases?.[0]?.id ?? null;
  let elementIds = [];
  if (canvasId) {
    const body = await fetch(`${base}/api/canvases/${canvasId}`, {
      headers: H,
    }).then((r) => r.json());
    const content = body.canvas?.content ?? body.content;
    const parsed = typeof content === "string" ? safeParse(content) : content;
    elementIds = (parsed?.elements ?? []).map((element) => element.id);
  }
  rows.push({
    name: project.name,
    id: project.id,
    canvasId,
    createdAt: project.createdAt ?? project.created_at,
    elements: elementIds,
  });
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

for (const row of rows) {
  console.log(
    `${row.name.padEnd(22)} ${String(row.createdAt).slice(0, 16)}  elements=${row.elements.length}` +
      `${row.elements.length ? ` [${row.elements.join(",")}]` : ""}  id=${row.id}`,
  );
}

const targets = process.argv.slice(2);
if (targets.length > 0) {
  for (const id of targets) {
    const res = await fetch(`${base}/api/projects/${id}`, {
      method: "DELETE",
      headers: { Authorization: H.Authorization },
    });
    const body = res.status === 204 ? "" : await res.text();
    console.log(`DELETE ${id} → ${res.status} ${body.slice(0, 200)}`);
  }
  const after = await fetch(`${base}/api/projects`, { headers: H }).then((r) =>
    r.json(),
  );
  console.log(
    "remaining:",
    (after.projects ?? []).map((p) => p.name).join(", ") || "(none)",
  );
}
