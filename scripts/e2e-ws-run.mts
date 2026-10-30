/**
 * 端到端验收：问卷两题 → 一次性作答 → 出图 → 图上画布。
 *
 * 真实链路，含 WebSocket：agent run 不是 HTTP 触发的。POST /api/agent/runs 只登记一条
 * accepted 记录，真正执行靠 WS 上发 command/agent.run，由 handler 消费 streamRun。
 * 不开 WS，run 会永远停在 accepted —— 这一点本身就值得记住。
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

const BASE = "http://127.0.0.1:8080";
const WS = "ws://127.0.0.1:3002/api/ws";
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const t0 = Date.now();
const log = (...args: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...args);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 1. 登录
const loginRes = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
  body: JSON.stringify({
    email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
    password: env.TEST_ACCOUNT_PASSWORD,
  }),
});
const { access_token: token, user } = await loginRes.json();
if (!token) throw new Error(`登录失败 ${loginRes.status}`);
log(`登录成功 ${user.email}`);
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };

// 2. 画布
const projects = await fetch(`${BASE}/api/projects`, { headers: H }).then((r) => r.json());
const project = projects.projects?.[0];
const canvasId: string = project?.primaryCanvas?.id ?? project?.canvases?.[0]?.id;
if (!canvasId) throw new Error("测试账号没有画布");
const beforeRes = await admin.from("canvases").select("content").eq("id", canvasId).single();
const beforeCount = ((beforeRes.data?.content as any)?.elements ?? []).length;
log(`画布 ${canvasId.slice(0, 8)} 现有元素 ${beforeCount}`);

// 3. 会话
const sessionRes = await fetch(`${BASE}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "E2E 验收：问卷 → 出图" }),
});
const sessionBody = await sessionRes.json();
if (sessionRes.status !== 201) {
  throw new Error(`建会话失败 ${sessionRes.status} ${JSON.stringify(sessionBody).slice(0, 160)}`);
}
const sessionId: string = sessionBody.session.id;
log(`会话 ${sessionId.slice(0, 8)}`);

// 4. WS（run 的真正执行器）
const ws = new WebSocket(
  `${WS}?token=${encodeURIComponent(token)}&connectionId=${randomUUID()}`,
);
await new Promise<void>((resolve, reject) => {
  ws.once("open", () => resolve());
  ws.once("error", (err) => reject(err));
  setTimeout(() => reject(new Error("WS 连接超时")), 15_000);
});
log("WS 已连接");

const seenTypes = new Map<string, number>();
let questionsSeen = false;
let ackRunId: string | undefined;
ws.on("message", (raw) => {
  let msg: any;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    return;
  }
  seenTypes.set(msg.type, (seenTypes.get(msg.type) ?? 0) + 1);
  if (msg.type === "command.ack" && msg.payload?.runId) ackRunId = msg.payload.runId;
  const text = JSON.stringify(msg);
  if (text.includes("ask_user_questions") && !questionsSeen) {
    log("  ⟵ 问卷工具被调用");
    questionsSeen = true;
  }
  if (msg.type === "error") log(`  ⟵ error ${text.slice(0, 180)}`);
});

async function sendRun(prompt: string): Promise<string> {
  ackRunId = undefined;
  ws.send(JSON.stringify({
    type: "command",
    action: "agent.run",
    payload: { sessionId, conversationId: randomUUID(), prompt, canvasId, accessToken: token },
  }));
  log(`→ 发送「${prompt.slice(0, 24)}…」`);
  // ack 比入库早：等 ack 里的 runId，别去猜「数据库里最新的 run」——那会拿到上一轮。
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (ackRunId) return ackRunId;
  }
  throw new Error("没等到 command.ack");
}

async function waitTerminal(runId: string, maxMs: number) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < maxMs) {
    const { data } = await admin
      .from("agent_runs")
      .select("id,status,error_code,error_message")
      .eq("id", runId)
      .single();
    const status = data?.status ?? "?";
    if (status !== last) {
      log(`  run ${runId.slice(0, 8)} ${status}`);
      last = status;
    }
    if (!["accepted", "queued", "running"].includes(status)) {
      if (data?.error_message) {
        log(`  错误 ${data.error_code}: ${String(data.error_message).slice(0, 140)}`);
      }
      return data;
    }
    await sleep(3000);
  }
  log("  ⚠ 等 run 超时");
  return null;
}

async function timeline() {
  const { data } = await admin
    .from("chat_messages")
    .select("role,content,content_blocks,created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  for (const m of (data ?? []) as any[]) {
    const tools = (Array.isArray(m.content_blocks) ? m.content_blocks : [])
      .filter((b: any) => b?.type === "tool")
      .map((b: any) => b.toolName);
    log(
      `  [${m.role}] ${String(m.content ?? "").replace(/\s+/g, " ").slice(0, 84)}${
        tools.length ? ` ⟨${[...new Set(tools)].join(",")}⟩` : ""
      }`,
    );
  }
}

// 5. 第一轮：要求问卷
const run1 = await sendRun("我要给一家咖啡店做品牌视觉。先用问卷问我两个问题确认方向，我问完答完你再动手。");
await waitTerminal(run1, 180_000);
log("=== 第一轮之后 ===");
await timeline();

// 6. 两题一次答完
const run2 = await sendRun(
  ["品牌名：三号焙房 NO.3 ROASTERY（数字徽章、工业复古）", "交付层级：内核＋基础物料（杯套/名片/手提袋）"].join("\n"),
);
await waitTerminal(run2, 300_000);

// 7. 等图上画布
let imageCount = beforeCount;
for (let i = 0; i < 40; i++) {
  const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
  const els = ((data?.content as any)?.elements ?? []) as any[];
  imageCount = els.filter((e) => e.type === "image" && !e.isDeleted).length;
  if (imageCount > beforeCount) break;
  await sleep(6000);
}

log("=== 完整时间线 ===");
await timeline();

const { data: jobs } = await admin
  .from("background_jobs")
  .select("id,status,error_code,error_message")
  .eq("canvas_id", canvasId)
  .eq("job_type", "image_generation")
  .order("created_at", { ascending: false })
  .limit(3);
log("=== 图片任务 ===");
for (const j of (jobs ?? []) as any[]) {
  log(`${j.id.slice(0, 8)} ${j.status} ${j.error_code ?? ""} ${String(j.error_message ?? "").slice(0, 70)}`);
}

log("=== 结论 ===");
log(`问卷工具被调用: ${questionsSeen ? "是" : "否"}`);
log(`画布图片 ${beforeCount} → ${imageCount} ${imageCount > beforeCount ? "✅ 图上去了" : "❌ 还是空的"}`);
log(`WS 消息类型 ${JSON.stringify([...seenTypes.entries()])}`);
ws.close();