/**
 * 一次性修补历史消息里"永久 running"的工具卡。
 *
 * 判据来自 agent_runs：run 完成 → 工具标完成（结果走了别的通道）；run 失败/超时 → 标失败并写明原因。
 * 幂等：只动 status === "running" 的块，跑第二遍没有可改的。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

import { finalizeToolBlocks, type TerminalKind } from "../apps/server/src/agent/finalize-tool-blocks.js";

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

const dryRun = !process.argv.includes("--apply");

const { data: msgs } = await admin
  .from("chat_messages")
  .select("id,session_id,content_blocks,created_at")
  .eq("role", "assistant")
  .order("created_at", { ascending: false })
  .limit(200);

let touched = 0;
for (const m of (msgs ?? []) as { id: string; session_id: string; content_blocks: unknown[] | null; created_at: string }[]) {
  const blocks = Array.isArray(m.content_blocks) ? m.content_blocks : [];
  const hasRunning = blocks.some(
    (b) => (b as { type?: string; status?: string })?.type === "tool" && (b as { status?: string }).status === "running",
  );
  if (!hasRunning) continue;

  const { data: runs } = await admin
    .from("agent_runs")
    .select("status")
    .eq("session_id", m.session_id)
    .order("created_at", { ascending: false })
    .limit(1);
  const status = ((runs ?? [])[0] as { status?: string } | undefined)?.status ?? "unknown";
  const terminal: TerminalKind =
    status === "completed" ? "completed" : status === "failed" ? "failed" : status === "canceled" ? "canceled" : "unknown";

  const fixed = finalizeToolBlocks(blocks as { type?: string; status?: unknown }[], terminal);
  const changed = fixed.filter((b, i) => b !== blocks[i]).length;
  console.log(`${m.created_at.slice(0, 19)} run=${status} → 修 ${changed} 块${dryRun ? "（预演）" : ""}`);
  if (!dryRun) {
    await admin.from("chat_messages").update({ content_blocks: fixed }).eq("id", m.id);
  }
  touched += 1;
}
console.log(`共 ${touched} 条消息${dryRun ? "需要修（加 --apply 生效）" : "已修"}`);
