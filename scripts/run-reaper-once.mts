/**
 * 对线上库跑一次僵尸 run 回收（就是 worker 里那个定时任务）。
 * 用法：npx tsx scripts/run-reaper-once.mts [--dry]
 */
import { createAdminSupabaseClient } from "../apps/server/src/supabase/admin.js";
import { loadServerEnv } from "../apps/server/src/config/env.js";
import { reapStaleRuns } from "../apps/server/src/features/agent-runs/stale-run-reaper.js";

const env = loadServerEnv();
const admin = createAdminSupabaseClient(env);

// 先看清理前有哪些可疑行
const before = await admin
  .from("agent_runs")
  .select("id,status,created_at")
  .in("status", ["accepted", "running"])
  .order("created_at");
const now = Date.now();
console.log("清理前 accepted/running：");
for (const row of before.data ?? []) {
  const ageMin = Math.round((now - new Date(row.created_at).getTime()) / 60000);
  console.log(`  ${String(row.id).slice(0, 8)} ${row.status.padEnd(9)} 已 ${ageMin} 分钟`);
}

if (process.argv.includes("--dry")) {
  console.log("\n[dry] 不写入");
} else {
  const result = await reapStaleRuns({ getAdminClient: () => admin });
  console.log(`\n回收完成：accepted=${result.accepted} running=${result.running}`);
}

const after = await admin
  .from("agent_runs")
  .select("id,status")
  .in("status", ["accepted", "running"])
  .order("created_at");
console.log(`清理后仍处于 accepted/running：${after.data?.length ?? 0} 条`);
for (const row of after.data ?? []) console.log(`  ${String(row.id).slice(0, 8)} ${row.status}`);
