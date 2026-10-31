/** Put a deliberately broken layout on a scratch canvas so the review panel has
 *  something real to find: a big artboard, grey 10px text, text on the edge. */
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

const canvasId = process.argv[2];
if (!canvasId) throw new Error("usage: probe-review-e2e.mjs <canvasId>");

const base = {
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
};

const board = {
  ...base,
  id: "board-1",
  type: "rectangle",
  x: 0,
  y: 0,
  width: 600,
  height: 600,
  backgroundColor: "#FFFFFF",
  strokeColor: "#CCCCCC",
};
const smallText = {
  ...base,
  id: "text-small",
  type: "text",
  x: 200,
  y: 250,
  width: 120,
  height: 12,
  text: "看不清的小字",
  fontSize: 9,
  strokeColor: "#F2F2F2",
  originalText: "看不清的小字",
  textAlign: "left",
  verticalAlign: "top",
  containerId: null,
  lineHeight: 1.25,
  autoResize: true,
};
const edgeText = {
  ...base,
  id: "text-edge",
  type: "text",
  x: 6,
  y: 300,
  width: 160,
  height: 32,
  text: "贴着画板边缘",
  fontSize: 28,
  strokeColor: "#111111",
  originalText: "贴着画板边缘",
  textAlign: "left",
  verticalAlign: "top",
  containerId: null,
  lineHeight: 1.25,
  autoResize: true,
};

const content = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "probe-review-e2e",
  elements: [board, smallText, edgeText],
  appState: { viewBackgroundColor: "#FFFFFF", gridSize: null },
  files: {},
});

const res = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}`, {
  method: "PUT",
  headers: H,
  // The API wants the scene object, not a serialised string.
  body: JSON.stringify({ content: JSON.parse(content) }),
});
console.log("PUT canvas →", res.status, (await res.text()).slice(0, 120));

const check = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}`, {
  headers: H,
});
const body = await check.json();
const parsed = JSON.parse(body.canvas?.content ?? body.content ?? "{}");
console.log(
  "elements now:",
  parsed.elements?.map((e) => `${e.type}:${e.id}`).join(", "),
);
