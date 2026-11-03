/**
 * 兑换码端到端自检：走 PostgREST，和服务器用的是同一条路。
 *
 * 验三件事，缺一件就说明收费闭环是假的：
 *   ① 能兑 —— 余额涨、流水落一条 purchase
 *   ② 同一个工作区不能重复兑 —— 靠 (code_id, workspace_id) 唯一索引
 *   ③ 匿名拿 anon key 直接打 RPC 必须被拒 —— 否则就是白刷额度的洞
 *
 * 用法：node --env-file=.env.local scripts/check-credit-redeem.mjs
 * 结束时会把码删掉、余额还原，不留痕迹。
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const anon = createClient(
  url,
  process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  {
    auth: { persistSession: false },
  },
);

const CODE = `PROBE-${Date.now()}`;
const { data: bal } = await svc
  .from("credit_balances")
  .select("workspace_id, balance")
  .order("balance", { ascending: false })
  .limit(1);
const { workspace_id: workspaceId, balance: before } = bal[0];
console.log("工作区:", workspaceId, "| 兑换前余额:", before);

const { error: mintErr } = await svc
  .from("credit_redeem_codes")
  .insert({ code: CODE, credits: 1000, note: "端到端探针" });
if (mintErr) {
  console.log("✗ 建码失败:", mintErr.message);
  process.exit(1);
}

const { data: ok, error: okErr } = await svc.rpc("redeem_credit_code", {
  p_code: CODE.toLowerCase(),
  p_workspace_id: workspaceId,
  p_user_id: null,
});
console.log(
  "① 兑换:",
  okErr ? `✗ ${okErr.message}` : `✓ ${JSON.stringify(ok)}`,
);

const { data: afterRow } = await svc
  .from("credit_balances")
  .select("balance")
  .eq("workspace_id", workspaceId)
  .single();
const { data: tx } = await svc
  .from("credit_transactions")
  .select("transaction_type, amount, balance_after, description")
  .eq("workspace_id", workspaceId)
  .order("created_at", { ascending: false })
  .limit(1);
console.log("   余额:", afterRow.balance, "| 流水:", JSON.stringify(tx[0]));

const { error: dupErr } = await svc.rpc("redeem_credit_code", {
  p_code: CODE,
  p_workspace_id: workspaceId,
  p_user_id: null,
});
console.log(
  "② 重复兑换:",
  dupErr?.message?.includes("CODE_ALREADY_REDEEMED")
    ? "✓ 拒绝"
    : `✗ ${dupErr?.message ?? "竟然成功"}`,
);

const { error: anonErr } = await anon.rpc("redeem_credit_code", {
  p_code: CODE,
  p_workspace_id: workspaceId,
  p_user_id: null,
});
console.log(
  "③ 匿名直接打 RPC:",
  anonErr ? `✓ 拒绝（${anonErr.message.slice(0, 50)}）` : "✗ 竟然成功",
);

// 清理：删码 + 余额回落 + 删探针流水
await svc.from("credit_redeem_codes").delete().eq("code", CODE);
await svc
  .from("credit_transactions")
  .delete()
  .eq("workspace_id", workspaceId)
  .eq("description", "端到端探针");
const { data: restored } = await svc
  .from("credit_balances")
  .update({ balance: before })
  .eq("workspace_id", workspaceId)
  .select("balance")
  .single();
console.log(
  "清理后余额:",
  restored.balance,
  before === restored.balance ? "✓ 已还原" : "✗ 未还原",
);
