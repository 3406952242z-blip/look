/**
 * brief 修复后的复核 + 个人主页 slug 验证。
 *
 * 期望：
 *   - 正确形状写入 → 200 且库里能读到
 *   - 未知字段 → 400（而不是 200 地清空已有 brief）
 *   - 空对象 → 400
 *   - 个人主页 /u/[slug] 能渲染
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

const { access_token: token, user } = await (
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

const brief = async () =>
  JSON.stringify(
    (await admin.from("canvases").select("brief").eq("id", canvasId).single()).data?.brief ?? null,
  );
const putBrief = (body: unknown) =>
  fetch(`${WEB}/api/canvases/${canvasId}/brief`, {
    method: "PUT",
    headers: JH,
    body: JSON.stringify(body),
  });

// 1. 正确形状
const okPut = await putBrief({ requiredText: ["克制，不要花哨"], targetSize: "1080x1080" });
const afterOk = await brief();
console.log(
  `${okPut.status === 200 && afterOk.includes("克制") ? "✅" : "❌"} 正确形状写入 ${okPut.status} → 库内 ${afterOk.slice(0, 90)}`,
);

// 2. 未知字段（旧逻辑会 200 清空）
const badPut = await putBrief({ someUnknownField: "x" });
const afterBad = await brief();
const survived = afterBad.includes("克制");
console.log(
  `${badPut.status === 400 && survived ? "✅" : "❌"} 未知字段 ${badPut.status}，原 brief ${survived ? "未被清空" : "被清空了"}`,
);

// 3. 空对象
const emptyPut = await putBrief({});
const afterEmpty = await brief();
console.log(
  `${emptyPut.status === 400 && afterEmpty.includes("克制") ? "✅" : "❌"} 空对象 ${emptyPut.status}，原 brief ${afterEmpty.includes("克制") ? "保留" : "丢失"}`,
);

// 4. 多包一层 {brief:{...}}（客户端常见写法）
const wrappedPut = await putBrief({ brief: { forbiddenText: ["禁用金色"] } });
const afterWrapped = await brief();
console.log(
  `${wrappedPut.status === 200 && afterWrapped.includes("禁用金色") ? "✅" : "❌"} 包一层写入 ${wrappedPut.status} → ${afterWrapped.slice(0, 80)}`,
);

// 5. 个人主页
const slug = "qa-test";
await admin.from("profiles").update({ slug, display_name: "QA 验收账号" }).eq("id", user.id);
const page = await fetch(`${WEB}/u/${slug}`, { redirect: "manual" });
const html = await page.text();
const painted = /QA 验收账号|QA/.test(html);
console.log(
  `${page.status === 200 && painted ? "✅" : "❌"} /u/${slug} HTTP ${page.status}，页面含昵称=${painted}`,
);
const api = await fetch(`${WEB}/api/community/profile/${slug}`);
console.log(`${api.ok ? "✅" : "❌"} GET /api/community/profile/${slug} = ${api.status}`);