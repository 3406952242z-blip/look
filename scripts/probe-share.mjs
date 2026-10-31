/** Share link → public read → reviewer comment → owner sees it → brief saved. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const base = "http://127.0.0.1:3002";
const canvasId = process.argv[2] ?? "2c4abece-990e-4934-819e-ef80860911f5";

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

const share = await fetch(`${base}/api/canvases/${canvasId}/share`, {
  method: "POST",
  headers: auth,
});
const shareBody = await share.json();
console.log(
  "1. create share:",
  share.status,
  "| token:",
  shareBody.token?.slice(0, 10),
  "…",
);

const pub = await fetch(`${base}/api/share/${shareBody.token}`);
const pubBody = await pub.json();
console.log(
  "2. public read:",
  pub.status,
  "| name:",
  pubBody.name,
  "| elements:",
  pubBody.content?.elements?.length ?? 0,
  "| comments:",
  pubBody.comments?.length ?? 0,
);

const comment = await fetch(`${base}/api/share/${shareBody.token}/comments`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    body: "标题再大一点，日期那行删掉",
    authorName: "王总",
    elementId: pubBody.content?.elements?.[0]?.id ?? null,
  }),
});
const commentBody = await comment.json();
console.log(
  "3. reviewer comment:",
  comment.status,
  "|",
  commentBody.comment?.authorName,
  "|",
  commentBody.comment?.body,
);

const owner = await fetch(`${base}/api/canvases/${canvasId}/comments`, {
  headers: auth,
});
const ownerBody = await owner.json();
console.log(
  "4. owner list:",
  owner.status,
  "| count:",
  ownerBody.comments?.length,
);

const resolve = await fetch(
  `${base}/api/canvases/${canvasId}/comments/${commentBody.comment?.id}/resolve`,
  { method: "POST", headers: auth },
);
console.log("5. resolve:", resolve.status);
const after = await (
  await fetch(`${base}/api/canvases/${canvasId}/comments`, { headers: auth })
).json();
console.log(
  "   resolved now:",
  after.comments?.filter((c) => c.resolved).length,
);

const brief = await fetch(`${base}/api/canvases/${canvasId}/brief`, {
  method: "PUT",
  headers: json,
  body: JSON.stringify({
    requiredText: ["拾豆", "手冲"],
    forbiddenText: ["最便宜"],
    brandColors: ["#1b4332", "#f5ede0", "not-a-color"],
  }),
});
const briefBody = await brief.json();
console.log("6. brief:", brief.status, "|", JSON.stringify(briefBody.brief));

const bad = await fetch(`${base}/api/share/nonexistent-token`);
console.log("7. bad token:", bad.status);
const revoked = await fetch(`${base}/api/canvases/${canvasId}/share`, {
  method: "DELETE",
  headers: auth,
});
const afterRevoke = await fetch(`${base}/api/share/${shareBody.token}`);
console.log(
  "8. revoke:",
  revoked.status,
  "| old link now:",
  afterRevoke.status,
);
console.log("token used:", shareBody.token);
