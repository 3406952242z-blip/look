/**
 * 生成兑换码。这是「人工收款」地区的收款入口：
 * 客户转账 → 你 mint 一个码 → 客户在应用里兑换 → 额度入账且有 purchase 流水可查。
 *
 * 用法：
 *   node --env-file=.env.local scripts/mint-redeem-code.mjs --credits 5000 --plan pro --note "微信转账 199"
 *   node --env-file=.env.local scripts/mint-redeem-code.mjs --credits 1200 --uses 5 --note "团购包"
 *
 * 参数：
 *   --credits  兑换后入账的额度（必填，正整数）
 *   --plan     顺带升级到哪个套餐：free/starter/pro/ultra/business（可选，不填只加额度）
 *   --uses     这个码能被几个不同工作区兑换（默认 1）
 *   --days     有效期天数（默认不过期）
 *   --note     备注，会写进流水描述，方便对账（建议写清渠道和金额）
 *
 * 码本身是 4 段 4 位，避开容易看错的 0/O/1/I，客户手抄不会怀疑人生。
 */
import { randomInt } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const credits = Number(flag("credits"));
const plan = flag("plan");
const uses = Number(flag("uses", "1"));
const days = flag("days") ? Number(flag("days")) : null;
const note = flag("note");

if (!Number.isInteger(credits) || credits <= 0) {
  console.error("--credits 必须是正整数，例如 --credits 5000");
  process.exit(1);
}
const VALID_PLANS = ["free", "starter", "pro", "ultra", "business"];
if (plan && !VALID_PLANS.includes(plan)) {
  console.error(`--plan 只能是 ${VALID_PLANS.join(" / ")}`);
  process.exit(1);
}

// 去掉易混字符：0/O、1/I/L、2/Z、5/S
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXY346789";
const makeCode = () =>
  Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      "",
    ),
  ).join("-");

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false } });

const code = makeCode();
const expiresAt = days
  ? new Date(Date.now() + days * 86400_000).toISOString()
  : null;

const { data, error } = await admin
  .from("credit_redeem_codes")
  .insert({
    code,
    credits,
    plan: plan ?? null,
    max_uses: Number.isInteger(uses) && uses > 0 ? uses : 1,
    expires_at: expiresAt,
    note: note ?? null,
  })
  .select("code, credits, plan, max_uses, expires_at, note")
  .single();

if (error) {
  console.error("生成失败:", error.message);
  process.exit(1);
}

console.log("\n兑换码已生成：");
console.log(`  码     ${data.code}`);
console.log(`  额度   ${data.credits}`);
if (data.plan) console.log(`  套餐   ${data.plan}`);
console.log(
  `  可用   ${data.max_uses} 次${data.expires_at ? `，有效期至 ${data.expires_at.slice(0, 10)}` : "，长期有效"}`,
);
if (data.note) console.log(`  备注   ${data.note}`);
console.log("\n发给客户即可，兑换入口在应用的「套餐与额度」页。\n");
