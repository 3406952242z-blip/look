import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY, {auth:{persistSession:false}});
for (const t of ["chat_sessions","sessions","conversations","chat_messages","agent_runs"]) {
  const r = await admin.from(t).select("id").limit(1);
  console.log(t.padEnd(16), r.error ? "✗ " + r.error.message.slice(0,50) : "✓ 有表");
}
