import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY, {auth:{persistSession:false}});
const sid = "c3b40e6f";
const sessions = await admin.from("sessions").select("id,canvas_id,title,updated_at").like("id", `${sid}%`).limit(2);
for (const s of (sessions.data ?? []) as any[]) console.log("session", s.id.slice(0,8), "canvas", s.canvas_id, "title", s.title);
const canvasId = (sessions.data ?? [])[0]?.canvas_id;

const jobs = await admin.from("background_jobs").select("id,status,canvas_id,result,payload,error_message").like("session_id", `${sid}%`).order("created_at",{ascending:false}).limit(3);
for (const j of (jobs.data ?? []) as any[]) {
  console.log("\njob", j.id.slice(0,8), j.status, "canvas", String(j.canvas_id).slice(0,8));
  console.log("  model:", j.payload?.model, "| title:", j.payload?.title);
  console.log("  result:", JSON.stringify(j.result).slice(0,200));
  console.log("  error:", String(j.error_message ?? "-").slice(0,120));
}

if (canvasId) {
  const { data } = await admin.from("canvases").select("content,updated_at").eq("id", canvasId).single();
  const els = ((data?.content as any)?.elements ?? []) as any[];
  const imgs = els.filter(e=>e.type==="image");
  console.log(`\n画布 ${canvasId.slice(0,8)} 更新于 ${data?.updated_at} 元素 ${els.length}，图片 ${imgs.length}（可见 ${imgs.filter(e=>!e.isDeleted).length}）`);
  for (const e of imgs.slice(-6)) console.log("   ", e.id.slice(0,8), "x=" + Math.round(e.x), "y=" + Math.round(e.y), "w=" + Math.round(e.width), e.isDeleted ? "DELETED" : "");
}
const msgs = await admin.from("chat_messages").select("role,content,content_blocks,created_at").like("session_id", `${sid}%`).order("created_at",{ascending:false}).limit(8);
console.log("\n=== 最近消息 ===");
for (const m of ((msgs.data ?? []) as any[]).reverse()) {
  console.log(`${m.created_at.slice(11,19)} [${m.role}] ${String(m.content ?? "").replace(/\s+/g," ").slice(0,80)}`);
  for (const b of Array.isArray(m.content_blocks) ? m.content_blocks : []) if (b?.type==="tool") console.log(`      ↳ ${b.toolName} ${JSON.stringify(b.input ?? b.args ?? {}).slice(0,110)}`);
}
