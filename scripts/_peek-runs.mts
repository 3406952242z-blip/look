/** 看最新 run 的状态和消息，判断端到端跑到哪一步了。 */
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
  .select("id,session_id,status,error_code,error_message,created_at")
  .order("created_at", { ascending: false })
  .limit(3);

for (const r of (runs ?? []) as any[]) {
  console.log(
    `${r.created_at} ${r.status} ${r.error_code ?? "-"} ${String(r.error_message ?? "").slice(0, 80)} session=${String(r.session_id).slice(0, 8)}`,
  );
}

const sid = (runs ?? [])[0]?.session_id;
if (sid) {
  const { data: msgs } = await admin
    .from("chat_messages")
    .select("role,content,content_blocks,created_at")
    .eq("session_id", sid)
    .order("created_at", { ascending: true });
  for (const m of (msgs ?? []) as any[]) {
    const tools = (Array.isArray(m.content_blocks) ? m.content_blocks : [])
      .filter((b: any) => b?.type === "tool")
      .map((b: any) => b.toolName);
    console.log(
      `  ${m.role}: ${String(m.content ?? "").replace(/\s+/g, " ").slice(0, 70)}${
        tools.length ? ` ⟨${[...new Set(tools)].join(",")}⟩` : ""
      }`,
    );
  }
  const { data: jobs } = await admin
    .from("background_jobs")
    .select("id,status,job_type,error_code,error_message,created_at")
    .order("created_at", { ascending: false })
    .limit(3);
  for (const j of (jobs ?? []) as any[]) {
    console.log(`  job ${j.id.slice(0, 8)} ${j.job_type} ${j.status} ${j.error_code ?? ""} ${String(j.error_message ?? "").slice(0, 60)}`);
  }
}