/**
 * 诊断「选完选项后没图」：看会话里最后一轮到底走到哪一步。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const { data: runs } = await admin
  .from("agent_runs")
  .select("id,session_id,status,error_code,error_message,model,created_at,updated_at")
  .order("created_at", { ascending: false })
  .limit(6);
console.log("=== 最近 6 次 run ===");
for (const r of (runs ?? []) as any[]) {
  console.log(
    `${r.created_at.slice(11, 19)} ${r.status.padEnd(9)} ${String(r.error_code ?? "-").padEnd(18)} ${String(r.error_message ?? "-").slice(0, 70)}`,
  );
}

const sessionId = (runs ?? [])[0]?.session_id;
if (sessionId) {
  const { data: msgs } = await admin
    .from("chat_messages")
    .select("role,content,content_blocks,created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(14);
  console.log(`\n=== 会话 ${sessionId.slice(0, 8)} 最近消息（新→旧）===`);
  for (const m of ((msgs ?? []) as any[]).reverse()) {
    const time = m.created_at.slice(11, 19);
    const text = String(m.content ?? "").replace(/\s+/g, " ").slice(0, 90);
    console.log(`${time} [${m.role}] ${text}`);
    for (const b of Array.isArray(m.content_blocks) ? m.content_blocks : []) {
      if (b?.type === "tool") {
        const input = b.input ?? b.args ?? {};
        const brief = JSON.stringify(input).slice(0, 150);
        console.log(`           ↳ ${b.toolName} ${brief}`);
      }
      if (b?.type === "questions" || b?.type === "plan") {
        console.log(`           ↳ block:${b.type} ${JSON.stringify(b).slice(0, 150)}`);
      }
    }
  }

  const { data: jobs } = await admin
    .from("background_jobs")
    .select("id,job_type,status,error_code,error_message,payload,created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(8);
  console.log(`\n=== 该会话的任务 ${(jobs ?? []).length} 个 ===`);
  for (const j of ((jobs ?? []) as any[])) {
    const model = j.payload?.model ?? "-";
    console.log(
      `${j.created_at.slice(11, 19)} ${j.job_type} ${j.status} model=${model} ${j.error_code ?? ""} ${String(j.error_message ?? "").slice(0, 80)}`,
    );
  }
}