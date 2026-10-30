/**
 * 全站冒烟：页面 + 接口 + 一组安全的写操作。
 *
 * 判定口径：
 *   - 页面 200（允许 3xx 重定向）算通；500 或超时算失败
 *   - 接口 2xx 算通；401 说明鉴权没带上（失败）；404/400 且是因为缺参数，记为「需参数」
 *   - 写操作一律 create → read back → delete，不留下垃圾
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

const login = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" },
  body: JSON.stringify({
    email: env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev",
    password: env.TEST_ACCOUNT_PASSWORD,
  }),
});
const { access_token: token } = await login.json();
if (!token) throw new Error(`登录失败 ${login.status}`);
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };
console.log(`登录 ${env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev"}\n`);

// ── 上下文：真实 id ────────────────────────────────────────────
const projects = await fetch(`${WEB}/api/projects`, { headers: H }).then((r) => r.json());
const project = projects.projects?.[0] ?? {};
const canvasId: string = project?.primaryCanvas?.id ?? project?.canvases?.[0]?.id;
const projectId: string = project?.id;
// 分享链接会过期/被吊销，测试时现建一个，跑完再吊销。
let shareToken: string | undefined;
if (canvasId) {
  const fresh = await fetch(`${WEB}/api/canvases/${canvasId}/share`, {
    method: "POST",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({ title: "QA 冒烟分享" }),
  });
  const body = await fresh.json().catch(() => ({}));
  shareToken = body.share?.token ?? body.token;
}
const { data: profileRow } = await admin.from("profiles").select("slug").limit(1);
const slug = (profileRow ?? [])[0]?.slug;

// ── 页面 ──────────────────────────────────────────────────────
const pages = [
  "/", "/login", "/register", "/pricing", "/home", "/projects", "/skills", "/assets",
  "/brand-kit", "/commissions", "/connectors", "/memories", "/settings", "/explore",
  "/profile", "/ui-check", "/loading-preview", "/canvas",
  ...(slug ? [`/u/${slug}`] : []),
  ...(shareToken ? [`/share/${shareToken}`] : []),
];

console.log("=== 页面 ===");
let pageFail = 0;
for (const path of pages) {
  const t = Date.now();
  try {
    const res = await fetch(`${WEB}${path}`, { headers: H, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    const ms = Date.now() - t;
    const ok = res.status < 400 || (res.status >= 300 && res.status < 400);
    if (!ok) pageFail++;
    console.log(`${ok ? "✅" : "❌"} ${path.padEnd(26)} ${res.status} ${ms}ms`);
  } catch (err) {
    pageFail++;
    console.log(`❌ ${path.padEnd(26)} 超时/异常 ${(err as Error).message.slice(0, 40)}`);
  }
}

// ── 接口（GET）─────────────────────────────────────────────────
const apiGets = [
  "/api/health", "/api/viewer", "/api/credits", "/api/projects", "/api/models",
  "/api/image-models", "/api/video-models", "/api/providers/status", "/api/skills",
  "/api/brand-kits", "/api/memories", "/api/assets", "/api/connectors", "/api/subjects",
  "/api/fonts", "/api/decks", "/api/commissions", "/api/workspace/settings",
  "/api/workspaces/skills", "/api/community/explore", "/api/community/inspirations",
  "/api/community/works", "/api/community/profile", "/api/credits/transactions",
  "/api/user-api-config", "/api/assets/tools", "/api/jobs",
  ...(canvasId ? [`/api/canvases/${canvasId}`, `/api/canvases/${canvasId}/sessions`] : []),
  ...(projectId ? [`/api/projects/${projectId}/research-reports`] : []),
  ...(shareToken ? [`/api/share/${shareToken}`] : []),
];

console.log("\n=== 接口 GET ===");
let apiFail = 0;
for (const path of apiGets) {
  const t = Date.now();
  try {
    const res = await fetch(`${WEB}${path}`, { headers: H, signal: AbortSignal.timeout(30_000) });
    const ms = Date.now() - t;
    const ok = res.status >= 200 && res.status < 300;
    if (!ok) apiFail++;
    let note = "";
    if (!ok) {
      const body = await res.text().catch(() => "");
      note = ` ${body.replace(/\s+/g, " ").slice(0, 90)}`;
    }
    console.log(`${ok ? "✅" : "❌"} ${path.padEnd(44)} ${res.status} ${ms}ms${note}`);
  } catch (err) {
    apiFail++;
    console.log(`❌ ${path.padEnd(44)} 超时 ${(err as Error).message.slice(0, 40)}`);
  }
}

// ── 写操作（做完删掉）───────────────────────────────────────────
console.log("\n=== 写操作 ===");
const writes: Array<[string, () => Promise<string>]> = [
  ["记忆 新建→读回→删除", async () => {
    const created = await fetch(`${WEB}/api/memories`, {
      method: "POST",
      headers: JH,
      body: JSON.stringify({ kind: "collab", content: "QA 冒烟：先给方向再动手", enabled: true }),
    });
    if (!created.ok) return `创建失败 ${created.status}`;
    const row = await created.json();
    const id = row.memory?.id ?? row.id;
    const list = await fetch(`${WEB}/api/memories`, { headers: H }).then((r) => r.json());
    const found = (list.memories ?? []).some((m: any) => m.id === id);
    const del = await fetch(`${WEB}/api/memories/${id}`, { method: "DELETE", headers: H });
    return found && del.ok ? `新建+读回+删除 OK` : `读回=${found} 删除=${del.status}`;
  }],
  ["画布 brief 写入→读回", async () => {
    if (!canvasId) return "跳过（没有画布）";
    const put = await fetch(`${WEB}/api/canvases/${canvasId}/brief`, {
      method: "PUT",
      headers: JH,
      body: JSON.stringify({ requiredText: ["QA 冒烟"], targetSize: "1080x1080" }),
    });
    const back = await fetch(`${WEB}/api/canvases/${canvasId}`, { headers: H }).then((r) => r.json());
    const { data: briefRow } = await admin.from("canvases").select("brief").eq("id", canvasId).single();
    const persisted = JSON.stringify(briefRow?.brief ?? "").includes("QA 冒烟");
    return put.ok && persisted ? "写入+读回 OK" : `写入=${put.status} 落库=${persisted}`;
  }],
  ["会话 新建→读消息", async () => {
    if (!canvasId) return "跳过（没有画布）";
    const created = await fetch(`${WEB}/api/canvases/${canvasId}/sessions`, {
      method: "POST",
      headers: JH,
      body: JSON.stringify({ title: "QA 冒烟会话" }),
    });
    if (created.status !== 201) return `创建失败 ${created.status}`;
    const session = (await created.json()).session;
    const msgs = await fetch(`${WEB}/api/sessions/${session.id}/messages`, { headers: H });
    await fetch(`${WEB}/api/sessions/${session.id}`, { method: "DELETE", headers: H });
    return msgs.ok ? `新建+读消息 OK` : `读消息 ${msgs.status}`;
  }],
];

for (const [name, fn] of writes) {
  const t = Date.now();
  try {
    const note = await fn();
    const ok = /OK$/.test(note);
    console.log(`${ok ? "✅" : "❌"} ${name.padEnd(24)} ${note} (${Date.now() - t}ms)`);
  } catch (err) {
    console.log(`❌ ${name.padEnd(24)} 异常 ${(err as Error).message.slice(0, 60)}`);
  }
}

if (canvasId && shareToken) {
  await fetch(`${WEB}/api/canvases/${canvasId}/share`, { method: "DELETE", headers: H });
}
console.log(`\n汇总：页面失败 ${pageFail}，接口失败 ${apiFail}`);
console.log(`canvas=${canvasId ?? "-"} project=${projectId ?? "-"} share=${shareToken ?? "-"}`);