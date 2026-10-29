import {
  executeCommission,
  mapRow,
  type CommissionRow,
} from "./commission-service.js";
import type { UserSupabaseClient } from "../../supabase/user.js";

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
  for (const row of rows) {
    const commission = mapRow(row);
    // Claim first: a 30s image call must not overlap the next tick.
    const claimAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (client as any)
      .from("design_commissions")
      .update({ next_run_at: claimAt })
      .eq("id", commission.id);
    try {
      const result = await executeCommission(client, commission);
      log(`commission ${commission.name} → ${result.imageUrl.slice(0, 80)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log(`commission ${commission.name} failed: ${message}`);
    }
  }
  return rows.length;
}