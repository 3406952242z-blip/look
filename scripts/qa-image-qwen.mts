/**
 * 千问生图端到端测试。
 *
 * 断言四件事：
 *   1. 当前生图模型确实是千问（/api/image-models + 任务 payload.model）
 *   2. 任务真的被 worker 领走并成功（不是排队超时）
 *   3. 图片落到了 Storage 且能下载
 *   4. 元素出现在画布上
 * 同时顺手用产品自己的接口验证公开主页。
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const WEB = "http://127.0.0.1:8080";
const WS = "ws://127.0.0.1:3002/api/ws";
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { access_token: token, user } = await (
  await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
      password: env.TEST_ACCOUNT_PASSWORD,
    }),
  })
).json();
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };

// 0. 公开主页（走产品自己的接口）
const setProfile = await fetch(`${WEB}/api/community/profile`, {
  method: "PATCH",
  headers: JH,
  body: JSON.stringify({ publicSlug: "qa-test", isPublic: true, displayName: "QA 验收账号" }),
});
const pubApi = await fetch(`${WEB}/api/community/profile/qa-test`);
const pubPage = await fetch(`${WEB}/u/qa-test`, { redirect: "manual" });
const pubHtml = await pubPage.text();
console.log(
  `${setProfile.ok && pubApi.ok ? "✅" : "❌"} 公开主页 API 设置=${setProfile.status} 读取=${pubApi.status}；页面=${pubPage.status} 含昵称=${/QA 验收账号/.test(pubHtml)}`,
);

// 1. 生图模型清点
const models = await fetch(`${WEB}/api/image-models`, { headers: H }).then((r) => r.json());
const list = (models.models ?? []).map((m: any) => m.id);
const qwen = list.filter((id: string) => /qwen/i.test(id));
console.log(`生图模型共 ${list.length} 个，千问 ${qwen.length} 个：${qwen.join(", ") || "(无)"}`);
console.log(`默认模型：${models.default ?? models.defaultModel ?? "(接口未返回)"}`);

// 2. 跑一轮真实出图
const projects = await fetch(`${WEB}/api/projects`, { headers: H }).then((r) => r.json());
const canvasId: string =
  projects.projects?.[0]?.primaryCanvas?.id ?? projects.projects?.[0]?.canvases?.[0]?.id;
const sessionRes = await fetch(`${WEB}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "QA 千问生图测试" }),
});
const sessionId: string = (await sessionRes.json()).session.id;

const beforeEls = ((await admin.from("canvases").select("content").eq("id", canvasId).single()).data
  ?.content as any)?.elements ?? [];
const beforeCount = beforeEls.filter((e: any) => e.type === "image" && !e.isDeleted).length;
log(`画布 ${canvasId.slice(0, 8)} 现有图片 ${beforeCount}`);

const ws = new WebSocket(`${WS}?token=${encodeURIComponent(token)}&connectionId=${randomUUID()}`);
await new Promise<void>((resolve, reject) => {
  ws.once("open", () => resolve());
  ws.once("error", reject);
  setTimeout(() => reject(new Error("WS 超时")), 15_000);
});
await sleep(2500);
log("WS 已连接");

let ackRunId: string | undefined;
ws.on("message", (raw) => {
  try {
    const msg = JSON.parse(String(raw));
    if (msg.type === "command.ack" && msg.payload?.runId) ackRunId = msg.payload.runId;
    if (msg.type === "error") log(`  ⟵ error ${JSON.stringify(msg).slice(0, 160)}`);
  } catch {
    /* ignore */
  }
});

async function sendRun(prompt: string) {
  ackRunId = undefined;
  ws.send(JSON.stringify({
    type: "command",
    action: "agent.run",
    payload: { sessionId, conversationId: randomUUID(), prompt, canvasId, accessToken: token },
  }));
  log(`→ ${prompt.slice(0, 30)}…`);
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (ackRunId) return ackRunId;
  }
  throw new Error("没等到 ack");
}

async function waitRun(runId: string, maxMs: number) {
  const deadline = Date.now() + maxMs;
  let last = "";
  while (Date.now() < deadline) {
    const { data } = await admin
      .from("agent_runs")
      .select("status,error_code,error_message")
      .eq("id", runId)
      .single();
    const status = data?.status ?? "?";
    if (status !== last) {
      log(`  run ${runId.slice(0, 8)} ${status}`);
      last = status;
    }
    if (!["accepted", "queued", "running"].includes(status)) return data;
    await sleep(3000);
  }
  return null;
}

const runId = await sendRun("生成一张 1:1 的咖啡徽章标志图，扁平矢量、单色，直接用千问模型出图，不要问我问题。");
await waitRun(runId, 240_000);

// 如果 agent 先出方案卡（成本闸门），补一句确认
const { data: jobs1 } = await admin
  .from("background_jobs")
  .select("id,status,payload")
  .eq("session_id", sessionId)
  .order("created_at", { ascending: false })
  .limit(1);
if (!jobs1?.length) {
  log("没直接出图，方案卡拦截 → 补一句「开始做」");
  const runId2 = await sendRun("开始做");
  await waitRun(runId2, 300_000);
}

// 3. 等任务完成
let job: any = null;
const jobDeadline = Date.now() + 300_000;
while (Date.now() < jobDeadline) {
  const { data } = await admin
    .from("background_jobs")
    .select("id,status,payload,result,error_code,error_message")
    .eq("session_id", sessionId)
    .eq("job_type", "image_generation")
    .order("created_at", { ascending: false })
    .limit(1);
  job = (data ?? [])[0];
  if (job && !["queued", "running", "accepted"].includes(job.status)) break;
  await sleep(4000);
}

log("=== 生图任务 ===");
if (!job) {
  log("❌ 没有创建任何生图任务");
} else {
  const model = String(job.payload?.model ?? "");
  log(`任务 ${job.id.slice(0, 8)} status=${job.status} model=${model} ${job.error_code ?? ""}`);
  log(`千问模型：${/qwen/i.test(model) ? "✅ " + model : "❌ 不是千问 → " + model}`);
  const result = (job.result ?? {}) as Record<string, any>;
  if (job.status === "succeeded") {
    // 4. 图能下载
    const signed = String(result.signed_url ?? "");
    const bucket = signed.match(/\/object\/(?:public|sign|authenticated)\/([^/]+)\//)?.[1];
    const dl = bucket
      ? await admin.storage.from(bucket).download(String(result.object_path))
      : { data: null, error: { message: "没有 signed_url" } };
    const size = dl.data ? (await dl.data.arrayBuffer()).byteLength : 0;
    log(`产物：${(size / 1024).toFixed(0)}KB ${result.mime_type ?? ""} ${size > 10_000 ? "✅ 可下载" : "❌ 下载失败 " + (dl.error as any)?.message}`);
  }
}

// 5. 画布是否出现新图
let afterCount = beforeCount;
for (let i = 0; i < 20; i++) {
  const els = (((await admin.from("canvases").select("content").eq("id", canvasId).single()).data
    ?.content as any)?.elements ?? []) as any[];
  afterCount = els.filter((e) => e.type === "image" && !e.isDeleted).length;
  if (afterCount > beforeCount) break;
  await sleep(4000);
}
log(`画布图片 ${beforeCount} → ${afterCount} ${afterCount > beforeCount ? "✅ 已上图" : "❌ 没上图"}`);

ws.close();