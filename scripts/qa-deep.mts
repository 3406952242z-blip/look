/**
 * 补充验证：分享链接（新建→读取→吊销）、brief 落库、个人主页 slug、decks 方法。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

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

const projects = await fetch(`${WEB}/api/projects`, { headers: H }).then((r) => r.json());
const canvasId: string =
  projects.projects?.[0]?.primaryCanvas?.id ?? projects.projects?.[0]?.canvases?.[0]?.id;

// 1. 个人主页 slug
const { data: profiles } = await admin.from("profiles").select("id,slug,display_name").limit(5);
const slugRow = (profiles ?? []).find((p) => p.slug);
console.log(
  slugRow
    ? `✅ 个人主页 slug=${slugRow.slug} → /u/${slugRow.slug}（HTTP ${(await fetch(`${WEB}/u/${slugRow.slug}`, { redirect: "manual" })).status}）`
    : "❌ 没有用户设置 slug，/u/[slug] 无从验证",
);

// 2. brief 落库（上次 PUT 返回 200 但读回没看到）
const put = await fetch(`${WEB}/api/canvases/${canvasId}/brief`, {
  method: "PUT",
  headers: JH,
  body: JSON.stringify({ brief: { audience: "QA-BRIEF-CHECK", tone: "克制" } }),
});
const { data: canvasRow } = await admin
  .from("canvases")
  .select("brief")
  .eq("id", canvasId)
  .single();
const briefText = JSON.stringify(canvasRow?.brief ?? null);
console.log(
  `${briefText.includes("QA-BRIEF-CHECK") ? "✅" : "❌"} brief 写入 status=${put.status} 库内=${briefText.slice(0, 120)}`,
);

// 3. 分享：新建 → 公开读取 → 吊销
const created = await fetch(`${WEB}/api/canvases/${canvasId}/share`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ title: "QA 分享验证" }),
});
const shareBody = await created.json().catch(() => ({}));
const shareToken = shareBody.share?.token ?? shareBody.token;
console.log(
  `${created.ok ? "✅" : "❌"} 分享新建 status=${created.status} token=${shareToken ? shareToken.slice(0, 10) + "…" : "无"}`,
);

if (shareToken) {
  // 公开读（不带 token，模拟甲方）
  const pub = await fetch(`${WEB}/api/share/${shareToken}`);
  const pubBody = await pub.text();
  console.log(`${pub.ok ? "✅" : "❌"} 公开读取 status=${pub.status} 体积=${(pubBody.length / 1024).toFixed(0)}KB`);

  const page = await fetch(`${WEB}/share/${shareToken}`, { redirect: "manual" });
  console.log(`${page.status === 200 ? "✅" : "❌"} 分享页面 HTTP ${page.status}`);

  // 评论
  const comment = await fetch(`${WEB}/api/share/${shareToken}/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: "QA 冒烟评论", authorName: "QA" }),
  });
  console.log(`${comment.ok ? "✅" : "❌"} 评论提交 status=${comment.status}`);

  const revoked = await fetch(`${WEB}/api/canvases/${canvasId}/share`, { method: "DELETE", headers: H });
  const afterRevoke = await fetch(`${WEB}/api/share/${shareToken}`);
  console.log(
    `${revoked.ok && afterRevoke.status === 404 ? "✅" : "❌"} 吊销 status=${revoked.status}，吊销后读取=${afterRevoke.status}`,
  );
}

// 4. decks：确认允许的方法
const decksGet = await fetch(`${WEB}/api/decks`, { headers: H });
console.log(`ℹ️ GET /api/decks = ${decksGet.status}（路由存在但只允许其它方法时，404 是正常的）`);