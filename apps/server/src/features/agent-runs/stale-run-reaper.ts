import type { AdminSupabaseClient } from "../../supabase/admin.js";

/**
 * 收掉「永远停在 accepted / running」的僵尸 run。
 *
 * 真实数据：库里攒了 4 条，最老的一条 accepted 停了 23.5 小时，还有一条 running 停了 7.3 小时。
 * 机制上很正常——`POST /api/agent/runs` 只负责写一行 accepted，真正执行靠客户端发
 * `command/agent.run`（WS）。用户关标签页、断网、刷新，那个命令就永远不会到；
 * 进程重启也会留下 running。而没有任何东西会回收它们，于是：
 *   · 数据库在说谎（这些 run 永远不会完成）
 *   · 用户重新进会话看到的是「思考中」而不是一个明确的失败
 *   · 统计里的失败率被稀释，问题看不出来
 *
 * 判定窗口要保守：run 自身上限是 900s，所以 running 超过 20 分钟、accepted 超过 5 分钟
 * 才算僵尸（accepted 是「还没开始」，正常情况几百毫秒内就会变 running）。
 */
export type StaleRunReaperOptions = {
  getAdminClient: () => AdminSupabaseClient;
  /** accepted 停留多久算僵尸，默认 5 分钟 */
  acceptedAfterMs?: number;
  /** running 停留多久算僵尸，默认 20 分钟（run 上限 900s + 余量） */
  runningAfterMs?: number;
  now?: () => Date;
};

export type StaleRunReaperResult = { accepted: number; running: number };

const ACCEPTED_MESSAGE =
  "这次请求没能启动（可能是页面关闭或网络中断）。可以重新发送一次。";
const RUNNING_MESSAGE =
  "这次请求中途断开了（服务重启或连接中断）。可以重新发送一次。";

export async function reapStaleRuns(
  options: StaleRunReaperOptions,
): Promise<StaleRunReaperResult> {
  const client = options.getAdminClient();
  const now = options.now?.() ?? new Date();
  const acceptedBefore = new Date(
    now.getTime() - (options.acceptedAfterMs ?? 5 * 60_000),
  ).toISOString();
  const runningBefore = new Date(
    now.getTime() - (options.runningAfterMs ?? 20 * 60_000),
  ).toISOString();

  const result: StaleRunReaperResult = { accepted: 0, running: 0 };

  const accepted = await client
    .from("agent_runs")
    .update({
      status: "failed",
      error_code: "run_never_started",
      error_message: ACCEPTED_MESSAGE,
      completed_at: now.toISOString(),
    })
    .eq("status", "accepted")
    .lt("created_at", acceptedBefore)
    .select("id");
  if (accepted.error) {
    console.error(
      "[stale-run-reaper] 收 accepted 失败:",
      accepted.error.message,
    );
  } else {
    result.accepted = accepted.data?.length ?? 0;
  }

  const running = await client
    .from("agent_runs")
    .update({
      status: "failed",
      error_code: "run_abandoned",
      error_message: RUNNING_MESSAGE,
      completed_at: now.toISOString(),
    })
    .eq("status", "running")
    .lt("created_at", runningBefore)
    .select("id");
  if (running.error) {
    console.error("[stale-run-reaper] 收 running 失败:", running.error.message);
  } else {
    result.running = running.data?.length ?? 0;
  }

  if (result.accepted || result.running) {
    console.warn(
      `[stale-run-reaper] 回收僵尸 run：accepted=${result.accepted} running=${result.running}`,
    );
  }
  return result;
}
