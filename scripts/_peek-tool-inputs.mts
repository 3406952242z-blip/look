/** 把那一轮 4 次 generate_image 的入参原样打出来，看有没有传参考图 / 品牌套件。 */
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

const sessionId = process.argv[2] ?? "f62fcb0f-0f57-46d3-a680-c45585c6d374";
const { data: msgs } = await admin
  .from("chat_messages")
  .select("role,content_blocks,created_at")
  .eq("session_id", sessionId)
  .order("created_at", { ascending: true });

let n = 0;
for (const m of (msgs ?? []) as any[]) {
  for (const b of Array.isArray(m.content_blocks) ? m.content_blocks : []) {
    if (b?.type !== "tool") continue;
    if (!["generate_image", "create_brand_kit"].includes(b.toolName)) continue;
    n++;
    const input = b.input ?? b.args ?? b.toolInput ?? b.arguments;
    console.log(`--- ${n}. ${b.toolName} ---`);
    console.log(JSON.stringify(input ?? b, null, 1).slice(0, 1200));
  }
}
console.log(`共 ${n} 次相关工具调用`);