/**
 * 接上一步：agent 出完方案卡（propose_plan 是成本闸门），必须有人点「开始做」才会真出图。
 * 这里用同一个会话补一句确认，然后等画布上出现图片。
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
const sessionId = process.argv[2];
const prompt = process.argv[3] ?? "开始做";
if (!sessionId) throw new Error("用法: tsx scripts/e2e-confirm-plan.mts <sessionId> [prompt]");

const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const loginRes = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
  body: JSON.stringify({
    email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
    password: env.TEST_ACCOUNT_PASSWORD,
  }),
});
const { access_token: token } = await loginRes.json();
if (!token) throw new Error(`登录失败 ${loginRes.status}`);

const { data: session } = await admin
  .from("chat_sessions")
  .select("id,canvas_id")
  .eq("id", sessionId)
  .single();
const canvasId: string = (session as any)?.canvas_id;
if (!canvasId) throw new Error("会话没有画布");

const before = await admin.from("canvases").select("content").eq("id", canvasId).single();
const beforeCount = ((before.data?.content as any)?.elements ?? []).length;
log(`会话 ${sessionId.slice(0, 8)} 画布 ${canvasId.slice(0, 8)} 现有元素 ${beforeCount}`);

const ws = new WebSocket(`${WS}?token=${encodeURIComponent(token)}&connectionId=${randomUUID()}`);
await new Promise<void>((resolve, reject) => {
  ws.once("open", () => resolve());
  ws.once("error", reject);
  setTimeout(() => reject(new Error("WS 超时")), 15_000);
});
log("WS 已连接");
// authenticateAndBind 是异步的：open 之后立刻发命令会被丢掉，等它绑完再发。
await sleep(2500);

// runId 只能从 ack 里拿。
//
// 之前用「查 agent_runs 里该会话最新的 run」来定位本轮，而 ack 比入库早，新 run 还没写进去，
// 于是抓到了上一轮已完成的 run，立刻判定结束——脚本报 ❌ 而产品其实正常。这是个假失败。
let ackRunId: string | undefined;
ws.on("message", (raw) => {
  try {
    const msg = JSON.parse(String(raw));
    if (msg.type === "command.ack" && msg.payload?.runId) ackRunId = msg.payload.runId;
    if (msg.type === "error") log(`  ⟵ error ${JSON.stringify(msg).slice(0, 180)}`);
  } catch {
    /* ignore */
  }
});

ws.send(JSON.stringify({
  type: "command",
  action: "agent.run",
  payload: { sessionId, conversationId: randomUUID(), prompt, canvasId, accessToken: token },
}));
log(`→ 发送「${prompt}」`);

let runId = ackRunId;
for (let i = 0; i < 30 && !runId; i++) {
  await sleep(500);
  runId = ackRunId;
}
if (!runId) throw new Error("没等到 command.ack");
log(`run ${runId.slice(0, 8)}`);

let last = "";
const runDeadline = Date.now() + 360_000;
while (Date.now() < runDeadline) {
  const { data } = await admin
    .from("agent_runs")
    .select("status,error_code,error_message")
    .eq("id", runId)
    .single();
  const status = data?.status ?? "?";
  if (status !== last) {
    log(`  status ${status}`);
    last = status;
  }
  if (!["accepted", "queued", "running"].includes(status)) {
    if (data?.error_message) log(`  错误 ${data.error_code}: ${String(data.error_message).slice(0, 140)}`);
    break;
  }
  await sleep(3000);
}

// 只想验链路、不想等出图时用 SKIP_CANVAS_WAIT=1
let imageCount = beforeCount;
const canvasWaits = process.env.SKIP_CANVAS_WAIT ? 0 : 25;
for (let i = 0; i < canvasWaits; i++) {
  const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
  const els = ((data?.content as any)?.elements ?? []) as any[];
  imageCount = els.filter((e) => e.type === "image" && !e.isDeleted).length;
  if (imageCount > beforeCount) break;
  await sleep(6000);
}

const { data: msgs } = await admin
  .from("chat_messages")
  .select("role,content,content_blocks,created_at")
  .eq("session_id", sessionId)
  .order("created_at", { ascending: true });
log("=== 时间线 ===");
for (const m of (msgs ?? []) as any[]) {
  const tools = (Array.isArray(m.content_blocks) ? m.content_blocks : [])
    .filter((b: any) => b?.type === "tool")
    .map((b: any) => b.toolName);
  log(
    `  [${m.role}] ${String(m.content ?? "").replace(/\s+/g, " ").slice(0, 80)}${
      tools.length ? ` ⟨${[...new Set(tools)].join(",")}⟩` : ""
    }`,
  );
}
log(`画布图片 ${beforeCount} → ${imageCount} ${imageCount > beforeCount ? "✅" : "❌"}`);
ws.close();