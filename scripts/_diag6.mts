import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY, {auth:{persistSession:false}});
const { data } = await admin.from("chat_messages").select("role,content,created_at").eq("session_id","c3b40e6f-0000-0000-0000-000000000000").limit(1);
const msgs = await admin.from("chat_messages").select("role,content").order("created_at",{ascending:false}).limit(30);
const last = ((msgs.data ?? []) as any[]).find(m=>m.role==="assistant");
console.log(String(last?.content ?? "").slice(0, 1400));
