/**
 * 探针：run 到底有没有把终态事件送到客户端。
 *
 * 症状：agent_runs 里已经是 completed，但前端收不到 run.completed，工具卡停在 running。
 * 这个脚本只做一件事——把 WS 上收到的每一种事件按时间打出来，然后跟 DB 状态对比。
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
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

const login = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.SUPABASE_ANON_KEY ?? env.SUPABASE_PUBLISHABLE_KEY!, "content-type": "application/json" },
  body: JSON.stringify({ email: "test@loomic.dev", password: env.TEST_ACCOUNT_PASSWORD }),
}).then((r) => r.json());
const token: string = login.access_token;
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };

const projects = await fetch(`${BASE}/api/projects`, { headers: H }).then((r) => r.json());
const canvasId: string = projects.projects?.[0]?.primaryCanvas?.id ?? projects.projects?.[0]?.canvases?.[0]?.id;
const session = await fetch(`${BASE}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "终态事件探针" }),
}).then((r) => r.json());
const sessionId: string = session.session.id;
log(`canvas ${canvasId.slice(0, 8)} · session ${sessionId.slice(0, 8)}`);

const ws = new WebSocket(`${WS}?token=${encodeURIComponent(token)}&connectionId=${randomUUID()}`);
await new Promise<void>((resolve, reject) => {
  ws.once("open", () => resolve());
  ws.once("error", reject);
  setTimeout(() => reject(new Error("WS 超时")), 15_000);
});

const events: { type: string; at: number }[] = [];
let ackRunId: string | undefined;
let socketClosed = false;
ws.on("message", (raw) => {
  let msg: any;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    return;
  }
  if (msg.type === "keep-alive") return;
  // 服务端可能把流事件包在 {type:"event", payload:{type:...}} 里，两种都记下来
  const inner = msg.payload?.type ?? msg.event?.type ?? null;
  events.push({ type: inner ? `${msg.type}(${inner})` : msg.type, at: Date.now() });
  if (events.length <= 8) console.log("  ⟵ raw:", JSON.stringify(msg).slice(0, 300));
  if (msg.type === "command.ack" && msg.payload?.runId) ackRunId = msg.payload.runId;
  if (msg.type === "error") log(`  ⟵ error ${JSON.stringify(msg).slice(0, 200)}`);
});
ws.on("close", (code, reason) => {
  socketClosed = true;
  log(`WS 关闭 code=${code} reason=${String(reason).slice(0, 80)}`);
});
ws.on("error", (err) => log(`WS error ${(err as Error).message}`));

ws.send(
  JSON.stringify({
    type: "command",
    action: "agent.run",
    payload: {
      sessionId,
      conversationId: randomUUID(),
      prompt: "只回四个字：收到了。不要调用任何工具。",
      canvasId,
      accessToken: token,
    },
  }),
);

for (let i = 0; i < 40 && !ackRunId; i++) await sleep(500);
if (!ackRunId) throw new Error("没等到 command.ack");
const runId = ackRunId;
log(`run ${runId.slice(0, 8)} ack 到手`);

const isTerminal = (t: string) => /run\.(completed|failed|canceled)/.test(t);
const deadline = Date.now() + 150_000;
let terminalType: string | null = null;
while (Date.now() < deadline) {
  const hit = events.find((e) => isTerminal(e.type));
  if (hit) {
    terminalType = hit.type;
    break;
  }
  if (socketClosed) break;
  await sleep(500);
}

const { data: run } = await admin
  .from("agent_runs")
  .select("id,status,error_code,error_message,completed_at")
  .eq("id", runId)
  .single();

console.log("\n──── 结果 ────");
console.log("WS 收到终态事件:", terminalType ?? "❌ 没有");
console.log("DB 状态:", run?.status, "| error:", run?.error_code ?? "-", "| completed_at:", run?.completed_at ?? "-");
console.log("WS 事件序列:", events.map((e) => e.type).join(" → ") || "(空)");
const lastDelta = [...events].reverse().find((e) => e.type === "message.delta");
const terminal = events.find((e) => isTerminal(e.type));
if (lastDelta) log(`最后一个 delta 距终态: ${terminal ? ((terminal.at - lastDelta.at) / 1000).toFixed(1) + "s" : "无终态"}`);
console.log("socket 关闭:", socketClosed);
ws.close();
process.exit(0);
