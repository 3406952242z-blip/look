/** 找出"持久化消息里工具卡状态还是 running"的那些轮次，看它们对应的 run 到底怎么了。 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

const { data: msgs } = await admin
  .from("chat_messages")
  .select("id,session_id,content_blocks,created_at")
  .eq("role", "assistant")
  .order("created_at", { ascending: false })
  .limit(120);

type Block = { type?: string; status?: string; toolName?: string; toolCallId?: string };
let stale = 0;
const rows: string[] = [];
for (const m of (msgs ?? []) as { id: string; session_id: string; content_blocks: Block[] | null; created_at: string }[]) {
  const blocks = Array.isArray(m.content_blocks) ? m.content_blocks : [];
  const running = blocks.filter((b) => b?.type === "tool" && b?.status === "running");
  if (running.length === 0) continue;
  stale += 1;
  const tools = running.map((b) => b.toolName).join(",");
  const { data: runs } = await admin
    .from("agent_runs")
    .select("id,status,error_code,error_message,created_at")
    .eq("session_id", m.session_id)
    .order("created_at", { ascending: false })
    .limit(1);
  const run = (runs ?? [])[0];
  rows.push(
    `${m.created_at.slice(0, 19)} 工具[${tools}] run=${run?.status ?? "?"} ${run?.error_code ?? ""} :: ${String(run?.error_message ?? "").slice(0, 60)}`,
  );
}

console.log(`最近 ${(msgs ?? []).length} 条助手消息里，${stale} 条含"永久 running"的工具卡`);
for (const r of rows.slice(0, 15)) console.log("  " + r);
