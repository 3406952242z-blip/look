/** 看 dadf8fda 上 7 个图片元素分别指向哪个文件，找出现在这 1 个「重复」到底是什么。 */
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

const id = process.argv[2] ?? "dadf8fda-1c19-4560-917f-9febbc0567b4";
const { data } = await admin.from("canvases").select("content").eq("id", id).single();
const content = (data?.content ?? {}) as any;
const els = (content.elements ?? []) as any[];
const files = (content.files ?? {}) as Record<string, any>;

console.log(`元素 ${els.length}，files ${Object.keys(files).length}`);
for (const el of els) {
  if (el.type !== "image") {
    console.log(`- ${el.type} deleted=${!!el.isDeleted}`);
    continue;
  }
  const f = files[String(el.fileId)];
  const ref = String(f?.storageUrl ?? f?.dataURL ?? "").slice(-44);
  console.log(
    `- image ${String(el.id).slice(0, 8)} deleted=${!!el.isDeleted} file=${String(el.fileId ?? "?").slice(0, 8)} ref=${ref || "(无)"} x=${Math.round(el.x ?? 0)} y=${Math.round(el.y ?? 0)}`,
  );
}