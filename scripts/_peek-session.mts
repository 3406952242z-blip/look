/** 找最近那个跑过问卷的会话 id，并看 chat_sessions 的真实列名。 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const { data: sessions, error } = await admin
  .from("chat_sessions")
  .select("*")
  .order("updated_at", { ascending: false })
  .limit(3);
if (error) console.log("chat_sessions 错误:", error.message);
for (const s of (sessions ?? []) as any[]) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !["content", "metadata"].includes(k)))));
}