import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY, {auth:{persistSession:false}});
const sid = process.argv[2] ?? "c3b40e6f";

const ses = await admin.from("sessions").select("id,canvas_id,title,updated_at").order("updated_at",{ascending:false}).limit(20);
const s = ((ses.data ?? []) as any[]).find(x => String(x.id).startsWith(sid));
console.log("error:", ses.error?.message ?? "无", "| 找到 session:", s ? s.id : "无");
if (!s) { for (const x of (ses.data ?? []) as any[]) console.log("  ", x.id.slice(0,8), x.canvas_id?.slice(0,8), x.title); process.exit(0); }

const canvasId = s.canvas_id;
const jobs = await admin.from("background_jobs").select("id,status,canvas_id,result,payload,error_message,created_at").order("created_at",{ascending:false}).limit(12);
for (const j of (jobs.data ?? []) as any[]) {
  if (!String(j.canvas_id ?? "").startsWith(String(canvasId).slice(0,8))) continue;
  console.log(`\njob ${j.id.slice(0,8)} ${j.status} model=${j.payload?.model}`);
  console.log("  title:", String(j.payload?.title ?? "").slice(0,60));
  console.log("  object_path:", String(j.result?.object_path ?? "-").slice(0,90));
  console.log("  error:", String(j.error_message ?? "-").slice(0,120));
}

const { data } = await admin.from("canvases").select("content,updated_at").eq("id", canvasId).single();
const els = ((data?.content as any)?.elements ?? []) as any[];
const files = ((data?.content as any)?.files ?? {}) as any;
const imgs = els.filter(e=>e.type==="image");
console.log(`\n画布 ${String(canvasId).slice(0,8)} 更新 ${data?.updated_at} | 元素 ${els.length} | 图片 ${imgs.length} | 可见 ${imgs.filter(e=>!e.isDeleted).length} | files ${Object.keys(files).length}`);
for (const e of imgs.slice(-8)) console.log("   ", e.id.slice(0,8), "x=" + Math.round(e.x), "y=" + Math.round(e.y), "w=" + Math.round(e.width), e.isDeleted ? "DELETED" : "", files[String(e.fileId)] ? "file✓" : "file✗");

const msgs = await admin.from("chat_messages").select("role,content,content_blocks,created_at,session_id").order("created_at",{ascending:false}).limit(40);
const mine = ((msgs.data ?? []) as any[]).filter(m => String(m.session_id).startsWith(sid)).reverse();
console.log(`\n=== 会话消息 ${mine.length} 条 ===`);
for (const m of mine.slice(-10)) {
  console.log(`${m.created_at.slice(11,19)} [${m.role}] ${String(m.content ?? "").replace(/\s+/g," ").slice(0,80)}`);
  for (const b of Array.isArray(m.content_blocks) ? m.content_blocks : []) if (b?.type==="tool") console.log(`      ↳ ${b.toolName} ${JSON.stringify(b.input ?? b.args ?? {}).slice(0,110)}`);
}
