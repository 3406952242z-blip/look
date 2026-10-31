/** End-to-end: once-mode commission that files into a project canvas, then a dry run. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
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
const auth = { authorization: `Bearer ${access_token}` };
const base = "http://127.0.0.1:3000";

const projects = await fetch(`${base}/api/projects`, { headers: auth }).then(
  (r) => r.json(),
);
const project = (projects.projects ?? [])[0];
console.log("project:", project?.id, project?.name);

const created = await fetch(`${base}/api/commissions`, {
  method: "POST",
  headers: H,
  body: JSON.stringify({
    name: "单次委托·验证",
    prompt: "极简：深墨绿底，中央一枚手绘感的咖啡豆线稿，米白细线，大面积留白",
    cadence: "once",
    aspectRatio: "1:1",
    projectId: project?.id ?? null,
  }),
}).then((r) => r.json());
const id = created.commission?.id;
console.log(
  "created:",
  id,
  "| mode:",
  created.commission?.mode,
  "| cadence:",
  created.commission?.cadence,
);

console.log("--- 试运行（不写历史状态） ---");
const t0 = Date.now();
const test = await fetch(`${base}/api/commissions/${id}/test`, {
  method: "POST",
  headers: auth,
});
const testBody = await test.json();
console.log(`test → ${test.status} in ${Date.now() - t0}ms`);
if (test.status === 200) {
  console.log("  image:", String(testBody.imageUrl).slice(0, 90));
  console.log(
    "  canvasId:",
    testBody.canvasId ?? "(none)",
    "| elementId:",
    testBody.elementId ?? "(none)",
  );
  console.log("  warning:", testBody.placementWarning ?? "(none)");
} else {
  console.log("  error:", JSON.stringify(testBody).slice(0, 200));
}

const afterTest = await fetch(`${base}/api/commissions`, {
  headers: auth,
}).then((r) => r.json());
const row = (afterTest.commissions ?? []).find((c) => c.id === id);
console.log(
  "after test → runCount:",
  row?.runCount,
  "| enabled:",
  row?.enabled,
  "| lastImage:",
  row?.lastImageUrl ? "set" : "null",
);

console.log("--- 正式执行（once 成功后自我停用，并进画布） ---");
const t1 = Date.now();
const run = await fetch(`${base}/api/commissions/${id}/run`, {
  method: "POST",
  headers: auth,
});
const runBody = await run.json();
console.log(`run → ${run.status} in ${Date.now() - t1}ms`);
if (run.status === 200) {
  console.log("  image:", String(runBody.imageUrl).slice(0, 90));
  console.log(
    "  canvasId:",
    runBody.canvasId ?? "(none)",
    "| elementId:",
    runBody.elementId ?? "(none)",
  );
  console.log("  warning:", runBody.placementWarning ?? "(none)");
  console.log(
    "  enabled after:",
    runBody.commission?.enabled,
    "| runCount:",
    runBody.commission?.runCount,
  );
} else {
  console.log("  error:", JSON.stringify(runBody).slice(0, 200));
}

const runs = await fetch(`${base}/api/commissions/${id}/runs`, {
  headers: auth,
}).then((r) => r.json());
console.log(
  "history:",
  (runs.runs ?? [])
    .map(
      (r) =>
        `${r.status}/${r.durationMs}ms/${r.canvasId ? "canvas" : "no-canvas"}`,
    )
    .join(" | "),
);
console.log("commissionId:", id);
