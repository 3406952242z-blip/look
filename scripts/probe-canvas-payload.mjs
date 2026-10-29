/** Size and time of the canvas payload — decides whether the 8s is bytes or queries. */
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
      email: "demo@loomic.dev",
      password: "LookDemo2026!",
    }),
  },
);
const { access_token: token } = await login.json();

const canvasId = process.argv[2] ?? "43f60af4-2a78-43ce-b26b-1b37f7d4b111";
for (let i = 0; i < 3; i++) {
  const t = Date.now();
  const res = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "accept-encoding": "gzip, br",
    },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const kb = (buf.length / 1024).toFixed(1);
  console.log(
    `${res.status} ${Date.now() - t}ms ${kb}KB enc=${res.headers.get("content-encoding") ?? "none"}`,
  );
}

// Where do the bytes live: elements, files, or something else?
const res = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}`, {
  headers: { Authorization: `Bearer ${token}` },
});
const json = await res.json();
const content = json.canvas?.content ?? {};
const size = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
console.log(
  "sections:",
  Object.entries({
    elements: content.elements,
    files: content.files,
    appState: content.appState,
  })
    .map(([k, v]) => `${k}=${(size(v) / 1024).toFixed(1)}KB`)
    .join(" "),
  `| elements=${content.elements?.length ?? 0} files=${Object.keys(content.files ?? {}).length}`,
);
