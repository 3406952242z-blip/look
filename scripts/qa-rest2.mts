/**
 * 上一轮 400 的正版重测：用 schema 要求的真实字段。
 * decks{name,html} / commissions{name,prompt,cadence} / subjects{name,imageDataUrl}
 * 另补：素材打标签、素材插入画布（前端真实会调的接口）。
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
let pass = 0;
let total = 0;
const check = (name: string, ok: boolean, note: string) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "✅" : "❌"} ${name.padEnd(24)} ${note}`);
};

const projects = await fetch(`${WEB}/api/projects`, { headers: H }).then((r) => r.json());
const canvasId: string =
  projects.projects?.[0]?.primaryCanvas?.id ?? projects.projects?.[0]?.canvases?.[0]?.id;

// deck：name + html（自包含 HTML）
const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font:16px/1.5 sans-serif}</style></head><body><h1>QA Deck</h1><p>${"冒烟测试页面内容。".repeat(8)}</p></body></html>`;
const deck = await fetch(`${WEB}/api/decks`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ name: "QA Deck", html }),
});
const deckBody = await deck.json().catch(() => ({}));
// 创建返回 {url, assetId, path}；打开用 assetId
const deckAssetId = deckBody.assetId ?? deckBody.deck?.assetId;
check("deck 创建", deck.ok && Boolean(deckAssetId), `status=${deck.status} asset=${String(deckAssetId ?? "-").slice(0, 8)}`);
if (deckAssetId) {
  const view = await fetch(`${WEB}/api/decks/view/${deckAssetId}`, { headers: H });
  const viewText = await view.text();
  check("deck 打开", view.ok && viewText.includes("QA Deck"), `status=${view.status} 含标题=${viewText.includes("QA Deck")}`);
}

// 委托：name + prompt + cadence
const commission = await fetch(`${WEB}/api/commissions`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({
    name: "QA 委托",
    prompt: "生成一张 1:1 测试图，扁平风格",
    cadence: "once",
    aspectRatio: "1:1",
  }),
});
const cBody = await commission.json().catch(() => ({}));
const cId = cBody.commission?.id ?? cBody.id;
check("委托创建", commission.ok && Boolean(cId), `status=${commission.status} ${commission.ok ? "" : JSON.stringify(cBody).slice(0, 100)}`);
if (cId) {
  // 单条 GET 没有这个路由，前端用的是列表 + /runs，所以这里只验历史
  const runs = await fetch(`${WEB}/api/commissions/${cId}/runs`, { headers: H });
  const list = await fetch(`${WEB}/api/commissions`, { headers: H }).then((r) => r.json());
  const inList = JSON.stringify(list).includes(cId);
  check("委托列表+历史", runs.ok && inList, `runs=${runs.status} 出现在列表=${inList}`);
  const del = await fetch(`${WEB}/api/commissions/${cId}`, { method: "DELETE", headers: H });
  check("委托删除", del.ok || del.status === 204, `status=${del.status}`);
}

// 主体：name + imageDataUrl
const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 30, g: 30, b: 30 } } })
  .png()
  .toBuffer();
const subject = await fetch(`${WEB}/api/subjects`, {
  method: "POST",
  headers: JH,
  body: JSON.stringify({ name: "QA 主体", imageDataUrl: `data:image/png;base64,${png.toString("base64")}` }),
});
const sBody = await subject.json().catch(() => ({}));
const sId = sBody.subject?.id ?? sBody.id;
check("主体创建", subject.ok && Boolean(sId), `status=${subject.status} ${subject.ok ? "" : JSON.stringify(sBody).slice(0, 100)}`);
if (sId) {
  const del = await fetch(`${WEB}/api/subjects/${sId}`, { method: "DELETE", headers: H });
  check("主体删除", del.ok || del.status === 204, `status=${del.status}`);
}

// 素材：上传 → 打标签 → 插入画布 → 删除
const form = new FormData();
form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "qa-asset.png");
const upload = await fetch(`${WEB}/api/assets/upload`, { method: "POST", headers: H, body: form });
const uBody = await upload.json().catch(() => ({}));
const assetId = uBody.asset?.id ?? uBody.id;
check("素材上传", upload.ok && Boolean(assetId), `status=${upload.status}`);
if (assetId) {
  const tags = await fetch(`${WEB}/api/assets/${assetId}/tags`, {
    method: "PATCH",
    headers: JH,
    body: JSON.stringify({ tags: ["qa", "冒烟"] }),
  });
  check("素材打标签", tags.ok, `status=${tags.status}`);

  const insert = await fetch(`${WEB}/api/assets/${assetId}/insert`, {
    method: "POST",
    headers: JH,
    body: JSON.stringify({ canvasId }),
  });
  check("素材插入画布", insert.ok, `status=${insert.status} ${JSON.stringify(await insert.json().catch(() => ({}))).slice(0, 80)}`);

  const del = await fetch(`${WEB}/api/assets/${assetId}`, { method: "DELETE", headers: H });
  check("素材删除", del.ok || del.status === 204, `status=${del.status}`);
}

console.log(`\n汇总：${pass}/${total} 通过`);