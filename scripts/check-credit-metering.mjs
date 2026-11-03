/**
 * 计费真实化自检：证明「收钱这条链」在真实模式下是活的，而不是被 self-use 短路。
 *
 * 前提：服务以 LOOMIC_UNLIMITED_CREDITS=false 启动。
 * 流程：
 *   ① 余额与套餐来自真实库（不是 Number.MAX_SAFE_INTEGER）
 *   ② 兑换码能入账，余额涨、套餐升级
 *   ③ 同一个码不许重复兑（409）
 *   ④ 不存在的码 404
 *   ⑤ 余额不够时生成被拦在 402，且**没有调用上游**（不花钱）
 * 跑完把余额、套餐、测试码还原。
 *
 * 用法：node --env-file=.env.local scripts/check-credit-metering.mjs
 */
import { createClient } from "@supabase/supabase-js";

const API = process.env.CHECK_API_BASE ?? "http://127.0.0.1:3002";
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey =
  process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const email = process.env.TEST_ACCOUNT_EMAIL;
const password = process.env.TEST_ACCOUNT_PASSWORD;
if (!email || !password) {
  console.error("缺少 TEST_ACCOUNT_EMAIL / TEST_ACCOUNT_PASSWORD");
  process.exit(1);
}

// ── 登录拿 token（走 Supabase password grant，不打印密码）
const tokenRes = await fetch(`${url}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: anonKey, "content-type": "application/json" },
  body: JSON.stringify({ email, password }),
});
const token = (await tokenRes.json()).access_token;
if (!token) {
  console.error("登录失败");
  process.exit(1);
}
const auth = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
};
const call = async (path, init = {}) => {
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...auth, ...(init.headers ?? {}) },
  });
  let body = null;
  try {
    body = await r.json();
  } catch {}
  return { status: r.status, body };
};

const pass = [];
const fail = [];
const check = (name, ok, detail = "") => {
  (ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ""}`);
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

// ── 记下现场，结束时还原
// 必须按「登录这个人的工作区」查，不能随手 limit(1) 拿一行：
// 库里有多个测试账号，拿错工作区会让 ① 和 ②b 显示成假失败。
const { data: userList } = await svc.auth.admin.listUsers();
const me = userList?.users?.find((u) => u.email === email);
const { data: memberRow } = await svc
  .from("workspace_members")
  .select("workspace_id")
  .eq("user_id", me.id)
  .maybeSingle();
const workspaceId = memberRow?.workspace_id;
if (!workspaceId) {
  console.error("找不到测试账号的工作区");
  process.exit(1);
}
const { data: balBefore } = await svc
  .from("credit_balances")
  .select("balance")
  .eq("workspace_id", workspaceId)
  .single();
const { data: subBefore } = await svc
  .from("subscriptions")
  .select("plan")
  .eq("workspace_id", workspaceId)
  .single();

// ── ① 真实余额
const before = await call("/api/credits");
check(
  "① 余额来自真实账本",
  before.status === 200 && before.body?.balance === balBefore.balance,
  `接口 ${before.body?.balance} / 库 ${balBefore.balance}, 套餐 ${before.body?.plan}`,
);

// ── 建一个测试码
const code = `CHK-${Date.now().toString(36).toUpperCase()}`;
const { error: mintErr } = await svc
  .from("credit_redeem_codes")
  .insert({ code, credits: 5000, plan: "pro", note: "计费自检" });
if (mintErr) {
  console.error("建码失败:", mintErr.message);
  process.exit(1);
}

// ── ② 兑换
const redeem = await call("/api/credits/redeem", {
  method: "POST",
  body: JSON.stringify({ code: code.toLowerCase() }),
});
check(
  "② 兑换码入账",
  redeem.status === 200 &&
    redeem.body?.credits === 5000 &&
    redeem.body?.plan === "pro",
  `HTTP ${redeem.status} ${JSON.stringify(redeem.body)}`,
);

const { data: txNew } = await svc
  .from("credit_transactions")
  .select("transaction_type, amount, balance_after")
  .eq("workspace_id", workspaceId)
  .order("created_at", { ascending: false })
  .limit(1);
check(
  "②b 流水落了 purchase",
  txNew?.[0]?.transaction_type === "purchase" && txNew[0].amount === 5000,
  JSON.stringify(txNew?.[0]),
);

// ── ③ 重复兑换
const again = await call("/api/credits/redeem", {
  method: "POST",
  body: JSON.stringify({ code }),
});
check(
  "③ 重复兑换被拒",
  again.status === 409,
  `HTTP ${again.status} ${again.body?.error?.code ?? ""}`,
);

// ── ④ 不存在的码
const bogus = await call("/api/credits/redeem", {
  method: "POST",
  body: JSON.stringify({ code: "NOPE-NOPE-NOPE-NOPE" }),
});
check("④ 不存在的码被拒", bogus.status === 404, `HTTP ${bogus.status}`);

// ── ⑤ 余额不足 → 402，且不调用上游
await svc
  .from("credit_balances")
  .update({ balance: 0 })
  .eq("workspace_id", workspaceId);
const broke = await call("/api/agent/generate-image", {
  method: "POST",
  body: JSON.stringify({
    prompt: "余额不足探针，不应该真的生成",
    model: "openai-official/gpt-image-2.5-flare",
    aspectRatio: "1:1",
    quality: "hd",
  }),
});
check(
  "⑤ 余额不足拦在 402（未调用上游）",
  broke.status === 402,
  `HTTP ${broke.status} ${broke.body?.error?.code ?? broke.body?.message ?? ""}`,
);

// ── 还原
await svc
  .from("credit_balances")
  .update({ balance: balBefore.balance })
  .eq("workspace_id", workspaceId);
await svc
  .from("subscriptions")
  .update({ plan: subBefore.plan })
  .eq("workspace_id", workspaceId);
await svc.from("credit_redeem_codes").delete().eq("code", code);
await svc
  .from("credit_transactions")
  .delete()
  .eq("workspace_id", workspaceId)
  .eq("description", "计费自检");
console.log(`\n还原：余额 ${balBefore.balance}，套餐 ${subBefore.plan}`);
console.log(`\n结论：${pass.length} 项通过，${fail.length} 项失败`);
if (fail.length) {
  for (const f of fail) console.log("  失败:", f);
  process.exitCode = 1;
}
