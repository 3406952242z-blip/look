/** 逐个文件条目看：有没有 dataURL、多长、storageUrl 是什么、元素引用对不对得上。 */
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

const canvasId = process.argv[2] ?? "dadf8fda-1c19-4560-917f-9febbc0567b4";
const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
const content = (data?.content ?? {}) as any;
const files = (content.files ?? {}) as Record<string, any>;
const els = (content.elements ?? []) as any[];

console.log(`content JSON 大小 ${(JSON.stringify(content).length / 1024).toFixed(0)}KB`);
console.log(`files ${Object.keys(files).length} 条`);
for (const [id, f] of Object.entries(files)) {
  const d = typeof f?.dataURL === "string" ? f.dataURL : "";
  const s = typeof f?.storageUrl === "string" ? f.storageUrl : "";
  const refs = els.filter((e) => String(e.fileId) === id).length;
  console.log(
    `${id.slice(0, 8)} 元素引用=${refs} dataURL=${d ? `${(d.length / 1024).toFixed(0)}KB ${d.slice(0, 26)}…` : "(无)"} storageUrl=${s ? `${s.slice(-42)}` : "(无)"}`,
  );
}
const missing = els.filter((e) => e.type === "image" && !e.isDeleted && !files[String(e.fileId)]);
console.log(`引用不到文件的可见图片: ${missing.length}`);
for (const e of missing) console.log(`  ${String(e.id).slice(0, 8)} fileId=${String(e.fileId).slice(0, 12)}`);