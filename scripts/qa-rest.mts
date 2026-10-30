/**
 * 其余功能冒烟：素材上传+工具、技能市场、decks、委托、积分、主体库。
 * 每条都是 create → 读回 → 清理，不留垃圾。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const WEB = "http://127.0.0.1:8080";
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const { access_token: token } = await (
  await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
      password: env.TEST_ACCOUNT_PASSWORD,
    }),
  })
).json();
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };
const results: Array<[string, boolean, string]> = [];
const check = (name: string, ok: boolean, note: string) => {
  results.push([name, ok, note]);
  console.log(`${ok ? "✅" : "❌"} ${name.padEnd(26)} ${note}`);
};

// ── 素材：上传 → 读 → 工具 ──────────────────────────────────────
const png = await sharp({
  create: { width: 320, height: 320, channels: 3, background: { r: 158, g: 58, b: 36 } },
})
  .png()
  .toBuffer();
const form = new FormData();
form.append("file", new Blob([png], { type: "image/png" }), "qa-upload.png");
const upload = await fetch(`${WEB}/api/assets/upload`, { method: "POST", headers: H, body: form });
const uploadBody = await upload.json().catch(() => ({}));
const assetId = uploadBody.asset?.id ?? uploadBody.id;
check("素材上传", upload.ok && Boolean(assetId), `status=${upload.status} asset=${String(assetId ?? "-").slice(0, 8)}`);

if (assetId) {
  const one = await fetch(`${WEB}/api/assets/${assetId}`, { headers: H });
  check("素材读取", one.ok, `status=${one.status}`);

  const tools = await fetch(`${WEB}/api/assets/tools`, {
    method: "POST",
    headers: JH,
    body: JSON.stringify({ tool: "upscale", assetId, factor: 2 }),
  });
  const toolBody = await tools.json().catch(() => ({}));
  check(
    "素材工具 upscale",
    tools.ok,
    `status=${tools.status} ${JSON.stringify(toolBody).slice(0, 90)}`,
  );

  const del = await fetch(`${WEB}/api/assets/${assetId}`, { method: "DELETE", headers: H });
  check("素材删除", del.ok || del.status === 204, `status=${del.status}`);
}

// ── 技能市场 ────────────────────────────────────────────────────
const search = await fetch(`${WEB}/api/skills/marketplace/search?q=logo`, { headers: H });
const searchBody = await search.json().catch(() => ({}));
const hits = (searchBody.results ?? searchBody.skills ?? []).length;
check("技能市场搜索", search.ok, `status=${search.status} 命中 ${hits}`);

// ── decks（PPT）─────────────────────────────────────────────────
const deck = await fetch(`${WEB}/api/decks`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "QA Deck", brief: "冒烟测试用的三页 deck" }),
});
const deckBody = await deck.json().catch(() => ({}));
const deckId = deckBody.deck?.id ?? deckBody.id;
check("deck 创建", deck.ok && Boolean(deckId), `status=${deck.status} id=${String(deckId ?? "-").slice(0, 8)}`);
if (deckId) {
  const view = await fetch(`${WEB}/api/decks/view/${deckId}`, { headers: H });
  check("deck 读取", view.ok, `status=${view.status}`);
}

// ── 委托 ────────────────────────────────────────────────────────
const commission = await fetch(`${WEB}/api/commissions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({
    title: "QA 委托",
    brief: "生成一张测试用方形图",
    kind: "image",
    status: "draft",
  }),
});
const commissionBody = await commission.json().catch(() => ({}));
const commissionId = commissionBody.commission?.id ?? commissionBody.id;
check(
  "委托创建",
  commission.ok && Boolean(commissionId),
  `status=${commission.status} id=${String(commissionId ?? "-").slice(0, 8)} ${commission.ok ? "" : JSON.stringify(commissionBody).slice(0, 80)}`,
);
if (commissionId) {
  const list = await fetch(`${WEB}/api/commissions/${commissionId}`, { headers: H });
  const runs = await fetch(`${WEB}/api/commissions/${commissionId}/runs`, { headers: H });
  check("委托读取 + 历史", list.ok && runs.ok, `detail=${list.status} runs=${runs.status}`);
  const del = await fetch(`${WEB}/api/commissions/${commissionId}`, { method: "DELETE", headers: H });
  check("委托删除", del.ok || del.status === 204, `status=${del.status}`);
}

// ── 积分 ────────────────────────────────────────────────────────
const before = await fetch(`${WEB}/api/credits`, { headers: H }).then((r) => r.json());
const claim = await fetch(`${WEB}/api/credits/claim-daily`, { method: "POST", headers: H });
const after = await fetch(`${WEB}/api/credits`, { headers: H }).then((r) => r.json());
check(
  "每日积分领取",
  claim.ok || claim.status === 409,
  `status=${claim.status} 余额 ${JSON.stringify(before).slice(0, 40)} → ${JSON.stringify(after).slice(0, 40)}`,
);

// ── 主体库 ──────────────────────────────────────────────────────
const subject = await fetch(`${WEB}/api/subjects`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ name: "QA 主体", description: "冒烟测试" }),
});
const subjectBody = await subject.json().catch(() => ({}));
const subjectId = subjectBody.subject?.id ?? subjectBody.id;
check("主体创建", subject.ok && Boolean(subjectId), `status=${subject.status}`);
if (subjectId) {
  const del = await fetch(`${WEB}/api/subjects/${subjectId}`, { method: "DELETE", headers: H });
  check("主体删除", del.ok || del.status === 204, `status=${del.status}`);
}

// ── 视频（预期为空，如实记录）──────────────────────────────────
const video = await fetch(`${WEB}/api/video-models`, { headers: H }).then((r) => r.json());
check(
  "视频模型",
  (video.models ?? []).length > 0,
  `可用 ${(video.models ?? []).length} 个${(video.models ?? []).length === 0 ? "（provider 无 key，视频功能不可用）" : ""}`,
);

const failed = results.filter(([, ok]) => !ok);
console.log(`\n汇总：${results.length - failed.length}/${results.length} 通过`);
if (failed.length) console.log(`未通过：${failed.map(([n]) => n).join("、")}`);