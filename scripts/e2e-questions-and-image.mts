/**
 * 端到端验收：问卷两题 → 一次性作答 → 出图 → 图上画布。
 *
 * 完全走真实链路（真的调模型、真的生一张图），只是把浏览器点击换成 HTTP。顺序：
 *   1. 密码登录拿 token
 *   2. 开一个新画布（项目不存在就建）
 *   3. 发第一句，要求 agent 先问两个问题
 *   4. agent 出问卷 → 把两题答案合并成**一条**消息发出去（这正是本次修复的行为）
 *   5. 等 run 结束、等画布出现图片元素
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const BASE = "http://127.0.0.1:8080";
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const t0 = Date.now();
const log = (...args: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...args);

// ── 1. 登录 ────────────────────────────────────────────────────
const loginRes = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
      password: env.TEST_ACCOUNT_PASSWORD,
    }),
  },
);
const { access_token: token, user } = await loginRes.json();
if (!token) throw new Error(`登录失败: ${loginRes.status}`);
log(`登录成功 ${user.email}`);

const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };

// ── 2. 找一个可用的画布 ────────────────────────────────────────
let canvasId: string;
const projects = await fetch(`${BASE}/api/projects`, { headers: H }).then((r) => r.json());
const project = projects.projects?.[0];
canvasId = project?.primaryCanvas?.id ?? project?.canvases?.[0]?.id;
if (!canvasId) throw new Error("测试账号没有画布，无法继续");
log(`使用画布 ${canvasId.slice(0, 8)}（项目「${project?.name ?? "-"}」）`);

const before = await admin.from("canvases").select("content").eq("id", canvasId).single();
const beforeCount = ((before.data?.content as any)?.elements ?? []).length;
log(`画布现有元素 ${beforeCount}`);

// ── 3. 发第一句 ────────────────────────────────────────────────
// run 接口要求 session 已存在：先按画布建一个，再用它返回的 id
const sessionRes = await fetch(`${BASE}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "E2E 验收：问卷调查 → 出图" }),
});
const sessionBody = await sessionRes.json();
if (sessionRes.status !== 201) {
  throw new Error(`建会话失败 ${sessionRes.status}: ${JSON.stringify(sessionBody).slice(0, 200)}`);
}
const sessionId: string = sessionBody.session.id;
const conversationId = randomUUID();

async function send(prompt: string) {
  const res = await fetch(`${BASE}/api/agent/runs`, {
    method: "POST",
    headers: JH,
    body: JSON.stringify({ sessionId, conversationId, prompt, canvasId, accessToken: token }),
  });
  const body = await res.json().catch(() => ({}));
  log(`→ 发送「${prompt.slice(0, 26)}…」 status=${res.status} run=${String(body.runId ?? "?").slice(0, 8)}`);
  if (res.status !== 200 && res.status !== 202) {
    throw new Error(`run 创建失败 ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body.runId;
}

/** 等这一轮 run 结束（agent_runs.status 不再 running/queued） */
async function waitIdle(maxMs = 180_000) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < maxMs) {
    const { data } = await admin
      .from("agent_runs")
      .select("id,status,error_code,error_message,created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(1);
    const run = data?.[0];
    if (run) {
      if (run.status !== last) log(`  run ${run.id.slice(0, 8)} → ${run.status}`);
      last = run.status;
      if (run.status !== "running" && run.status !== "queued") {
        if (run.error_message) log(`  错误: ${run.error_code} ${String(run.error_message).slice(0, 120)}`);
        return run;
      }
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  log("  ⚠ 等待 run 超时");
  return null;
}

async function messages() {
  const { data } = await admin
    .from("chat_messages")
    .select("role,content,content_blocks,created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  return data ?? [];
}

function toolNames(m: any): string[] {
  const blocks = Array.isArray(m.content_blocks) ? m.content_blocks : [];
  return blocks.filter((b: any) => b?.type === "tool").map((b: any) => b.toolName);
}

await send("我要给一家咖啡店做品牌。你先用问卷问我两个问题确认方向（品牌名 / 风格），我问完答完你再动手。");
let run = await waitIdle();

let msgs = await messages();
for (const m of msgs as any[]) {
  const tools = toolNames(m);
  log(`  [${m.role}] ${String(m.content ?? "").replace(/\s+/g, " ").slice(0, 90)}${tools.length ? ` ⟨${tools.join(",")}⟩` : ""}`);
}

// ── 4. 两题一次答完 ────────────────────────────────────────────
const answered = (msgs as any[]).some((m) => toolNames(m).includes("ask_user_questions"));
log(answered ? "agent 确实发了问卷" : "⚠ agent 没发问卷（直接干别的了），仍按一条消息继续");

await send(
  [
    "品牌名：三号焙房 NO.3 ROASTERY（数字徽章、工业复古）",
    "交付层级：内核＋基础物料（杯套/名片/手提袋）",
  ].join("\n"),
);
run = await waitIdle(240_000);

// ── 5. 等画布出现图片 ─────────────────────────────────────────
const deadline = Date.now() + 240_000;
let imageCount = 0;
while (Date.now() < deadline) {
  const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
  const content = (data?.content ?? {}) as any;
  const els = content.elements ?? [];
  imageCount = els.filter((e: any) => e.type === "image" && !e.isDeleted).length;
  if (imageCount > beforeCount) break;
  await new Promise((r) => setTimeout(r, 6000));
}

msgs = await messages();
log("=== 最终时间线 ===");
for (const m of msgs as any[]) {
  const tools = toolNames(m);
  log(`[${m.role}] ${String(m.content ?? "").replace(/\s+/g, " ").slice(0, 100)}${tools.length ? ` ⟨${tools.join(",")}⟩` : ""}`);
}

const { data: jobs } = await admin
  .from("background_jobs")
  .select("id,status,error_code,error_message,created_at")
  .eq("canvas_id", canvasId)
  .eq("job_type", "image_generation")
  .order("created_at", { ascending: false })
  .limit(3);
log("=== 图片任务 ===");
for (const j of jobs ?? []) {
  log(`${j.id.slice(0, 8)} ${j.status} ${j.error_code ?? ""} ${String(j.error_message ?? "").slice(0, 80)}`);
}

log("=== 结论 ===");
log(`画布图片元素 ${beforeCount} → ${imageCount} ${imageCount > beforeCount ? "✅ 图上去了" : "❌ 还是空的"}`);
console.log(`canvas=${canvasId} session=${sessionId}`);