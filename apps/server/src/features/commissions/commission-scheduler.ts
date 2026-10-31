import type { UserSupabaseClient } from "../../supabase/user.js";
import {
  type CommissionCredits,
  type CommissionRow,
  executeCommission,
  mapRow,
} from "./commission-service.js";

/**
 * Runs whichever commissions are due.
 *
 * Two at a time, at most — a scheduled image costs money and a backlog of ten should
 * trickle out rather than fire at once. Rows are claimed by pushing next_run_at
 * forward before the call, so a crash mid-run cannot produce a tight retry loop.
 */
export async function runDueCommissions(
  getAdminClient: () => unknown,
  log: (message: string) => void,
  credits?: CommissionCredits,
): Promise<number> {
  // The admin client satisfies the same surface the service uses (from/storage);
  // background work has no user token to borrow.
  const client = getAdminClient() as UserSupabaseClient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any)
    .from("design_commissions")
    .select("*")
    .eq("enabled", true)
    .lte("next_run_at", new Date().toISOString())
    .order("next_run_at", { ascending: true })
    .limit(2);

  if (error) {
    log(`commission tick: query failed ${error.message}`);
    return 0;
  }

  const rows = (data ?? []) as CommissionRow[];
  let claimedCount = 0;
  for (const row of rows) {
    const commission = mapRow(row);
    // 抢占必须是原子的：以前是「无条件 update」，两个实例（或多副本）在同一 tick
    // 会各自拿到同一批行并各跑一次 —— 同一张图付两次钱、写两条 commission_runs。
    // 现在把读到的 next_run_at 作为条件，0 行更新即说明别人先抢到了。
    const claimAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: claimed } = await (client as any)
      .from("design_commissions")
      .update({ next_run_at: claimAt })
      .eq("id", commission.id)
      .eq("next_run_at", row.next_run_at)
      .select("id");
    if (!claimed || claimed.length === 0) {
      log(
        `commission ${commission.name}: already claimed by another worker, skipping`,
      );
      continue;
    }
    claimedCount += 1;
    try {
      const result = await executeCommission(client, commission, {
        ...(credits ? { credits } : {}),
      });
      log(`commission ${commission.name} → ${result.imageUrl.slice(0, 80)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log(`commission ${commission.name} failed: ${message}`);
    }
  }
  return claimedCount;
}
