/**
 * 全局功能体检：一条命令把主要接口过一遍，全部 PASS/FAIL 打表。
 * 只读为主；导出类接口会真跑一次（会消耗一点 CPU，不扣积分、不调模型）。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const GATEWAY = "http://127.0.0.1:8080";
const API = "http://127.0.0.1:3002";
const results: { name: string; ok: boolean; note: string }[] = [];
const check = (name: string, ok: boolean, note = "") => {
  results.push({ name, ok, note });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  · " + note : ""}`);
};

// ── 1. 登录 ─────────────────────────────────────────────
const login = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.SUPABASE_ANON_KEY ?? env.SUPABASE_PUBLISHABLE_KEY!, "content-type": "application/json" },
  body: JSON.stringify({ email: "test@loomic.dev", password: env.TEST_ACCOUNT_PASSWORD }),
});
const auth = await login.json();
check("登录 test@loomic.dev", Boolean(auth.access_token), `HTTP ${login.status}`);
const token: string = auth.access_token;
const H = { authorization: `Bearer ${token}` };
const JH = { ...H, "content-type": "application/json" };
const j = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { ...init, headers: { ...JH, ...(init?.headers ?? {}) } });
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
};

// ── 2. 基础读接口 ───────────────────────────────────────
const health = await fetch(`${API}/api/health`);
check("API 健康检查", health.ok, `HTTP ${health.status}`);

const viewer = await j(`${API}/api/viewer`);
check("会话身份 /api/viewer", viewer.status === 200 && Boolean(viewer.body?.profile?.email), `${viewer.body?.profile?.email} · 工作区 ${viewer.body?.workspace?.name ?? "?"}`);

const projects = await j(`${API}/api/projects`);
const project = projects.body?.projects?.[0];
const canvasId: string = project?.primaryCanvas?.id ?? project?.canvases?.[0]?.id;
check("项目列表", projects.status === 200 && Boolean(project), `${projects.body?.projects?.length ?? 0} 个项目`);
check("画布存在", Boolean(canvasId), canvasId ? canvasId.slice(0, 8) : "无");

const canvas = await j(`${API}/api/canvases/${canvasId}`);
const elements = canvas.body?.canvas?.content?.elements ?? [];
check("画布内容", canvas.status === 200 && Array.isArray(elements), `${elements.length} 个元素`);
const imageElement = elements.find((e: any) => e.type === "image" && !e.isDeleted);

const credits = await j(`${API}/api/credits`);
check("积分余额", credits.status === 200, JSON.stringify(credits.body).slice(0, 60));

const models = await j(`${API}/api/models`);
check("模型列表", models.status === 200, `${models.body?.models?.length ?? "?"} 个`);
const imageModels = await j(`${API}/api/image-models`);
check("生图模型列表", imageModels.status === 200, `${imageModels.body?.models?.length ?? "?"} 个`);
const providers = await j(`${API}/api/providers/status`);
check("Provider 状态", providers.status === 200, `HTTP ${providers.status}`);

const skills = await j(`${API}/api/skills`);
check("技能列表", skills.status === 200, `${skills.body?.skills?.length ?? "?"} 个`);
const badSkill = await j(`${API}/api/skills/not-a-uuid`);
check("技能查询的坏 id 返回 404（不是 500）", badSkill.status === 404, `HTTP ${badSkill.status}`);

const connectors = await j(`${API}/api/connectors`);
check("连接器（项目级）", connectors.status === 200, `HTTP ${connectors.status}`);
const commissions = await j(`${API}/api/commissions`);
check("委托列表", commissions.status === 200, `HTTP ${commissions.status}`);
const assets = await j(`${API}/api/assets`);
check("素材库", assets.status === 200, `HTTP ${assets.status}`);
const brandKits = await j(`${API}/api/brand-kits`);
check("品牌套件", brandKits.status === 200, `HTTP ${brandKits.status}`);
const memories = await j(`${API}/api/memories`);
check("记忆", memories.status === 200, `HTTP ${memories.status}`);

// ── 3. 字体服务 ─────────────────────────────────────────
const fontTtf = await fetch(`${API}/api/fonts/file?family=Virgil`);
const ttfBuf = Buffer.from(await fontTtf.arrayBuffer());
// TrueType 的文件头是二进制的 00 01 00 00（不是 ASCII "ttf"），CFF 是 OTTO
const ttfMagic = ttfBuf.subarray(0, 4).toString("hex");
check(
  "字体 TTF（转曲用）",
  fontTtf.ok && ttfBuf.length > 1000 && ["00010000", "4f54544f", "74727565"].includes(ttfMagic),
  `${ttfBuf.length} bytes · 头 ${ttfMagic}`,
);
const fontWeb = await fetch(`${API}/api/fonts/web?family=Virgil`);
const woffBuf = Buffer.from(await fontWeb.arrayBuffer());
check(
  "字体 woff2（画布自托管）",
  fontWeb.ok && woffBuf.length > 1000 && woffBuf.subarray(0, 4).toString("latin1") === "wOF2",
  `${woffBuf.length} bytes`,
);

// ── 4. 导出链路 ─────────────────────────────────────────
const psd = await fetch(`${API}/api/canvases/${canvasId}/export/psd`, { method: "POST", headers: H });
const psdBuf = Buffer.from(await psd.arrayBuffer());
check(
  "导出 PSD",
  psd.ok && psdBuf.subarray(0, 4).toString("latin1") === "8BPS",
  `${psdBuf.length} bytes · 文字层 ${psd.headers.get("x-text-layers")} · 位图兜底 ${psd.headers.get("x-text-rasters")}`,
);

const psdZip = await fetch(`${API}/api/canvases/${canvasId}/export/psd-batch?compress=1`, { method: "POST", headers: H });
const zipBuf = Buffer.from(await psdZip.arrayBuffer());
check(
  "整套 PSD（zip 压缩）",
  psdZip.ok && zipBuf.subarray(0, 2).toString("latin1") === "PK",
  `${zipBuf.length} bytes`,
);

// SVG 导出在浏览器里做（转曲要字体、要 opentype.js），服务端没有这条路由。
// 这里只验证它依赖的两件事：字体服务（上面已测）+ 画布页可达（下面已测）。

if (imageElement) {
  const traced = await fetch(`${API}/api/canvases/${canvasId}/trace`, {
    method: "POST",
    headers: JH,
    body: JSON.stringify({ elementId: imageElement.id, maxColors: 8 }),
  });
  const tracedText = traced.ok ? await traced.text() : "";
  check(
    "位图描摹",
    traced.ok && tracedText.includes("<svg"),
    `${Buffer.byteLength(tracedText)} bytes · 路径 ${traced.headers.get("x-trace-paths")}`,
  );
} else {
  check("位图描摹", false, "画布里没有图片元素可测");
}

// ── 5. 可画连接器（未连接应为 409，不是崩）────────────────
const canvaStatus = await j(`${API}/api/integrations/canva/status`);
check("可画连接状态", canvaStatus.status === 200, JSON.stringify(canvaStatus.body).slice(0, 50));
const canvaDesigns = await j(`${API}/api/integrations/canva/designs`);
check("可画设计列表未连接时的行为", canvaDesigns.status === 409, `HTTP ${canvaDesigns.status}`);

// ── 6. 会话与 agent 运行 ─────────────────────────────────
const session = await j(`${API}/api/canvases/${canvasId}/sessions`, {
  method: "POST",
  body: JSON.stringify({ title: "全局体检" }),
});
const sessionId: string = session.body?.session?.id;
check("新建会话", session.status === 201 && Boolean(sessionId), `HTTP ${session.status}`);

const ws = new WebSocket(`ws://127.0.0.1:3002/api/ws?token=${encodeURIComponent(token)}&connectionId=${crypto.randomUUID()}`);
const wsOpen = await new Promise<boolean>((resolve) => {
  ws.once("open", () => resolve(true));
  ws.once("error", () => resolve(false));
  setTimeout(() => resolve(false), 15_000);
});
check("WebSocket 连接", wsOpen);

let terminal = "";
let ackRunId = "";
ws.on("message", (raw) => {
  const msg = JSON.parse(String(raw));
  if (msg.type === "command.ack" && msg.payload?.runId) ackRunId = msg.payload.runId;
  const inner = msg.event?.type ?? msg.payload?.type;
  if (inner && /run\.(completed|failed|canceled)/.test(inner)) terminal = inner;
});
ws.send(
  JSON.stringify({
    type: "command",
    action: "agent.run",
    payload: {
      sessionId,
      conversationId: crypto.randomUUID(),
      prompt: "只回两个字：正常。不要调用工具。",
      canvasId,
      accessToken: token,
    },
  }),
);
for (let i = 0; i < 120 && !terminal; i++) await new Promise((r) => setTimeout(r, 1000));
check("agent 收到终态事件", Boolean(terminal), terminal || "90s 内没等到");
ws.close();

if (terminal) {
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const { data: msgs } = await admin
    .from("chat_messages")
    .select("content_blocks")
    .eq("session_id", sessionId)
    .eq("role", "assistant");
  const blocks = (msgs ?? []).flatMap((m: any) => (Array.isArray(m.content_blocks) ? m.content_blocks : []));
  const stuck = blocks.filter((b: any) => b?.type === "tool" && b?.status === "running").length;
  check("落库消息里没有永久 running 的工具卡", stuck === 0, `running 块 ${stuck} 个`);
}

// ── 7. 前端可达性 ───────────────────────────────────────
const buildId = await fetch(`${GATEWAY}/build-id`).then((r) => r.json()).catch(() => null);
const diskId = readFileSync(new URL("../apps/web/.next/BUILD_ID", import.meta.url), "utf8").trim();
check("线上构建号与磁盘一致", buildId?.buildId === diskId, `${buildId?.buildId}`);

const loginPage = await fetch(`${GATEWAY}/login`);
check("登录页可访问", loginPage.ok, `HTTP ${loginPage.status}`);
const canvasPage = await fetch(`${GATEWAY}/canvas?id=${canvasId}`);
check("画布页可访问", canvasPage.ok, `HTTP ${canvasPage.status}`);

const failed = results.filter((r) => !r.ok);
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
if (failed.length) console.log("失败项:", failed.map((f) => f.name).join(" / "));
process.exit(failed.length ? 1 : 0);
