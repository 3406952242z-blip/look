/**
 * 收尾清理 dadf8fda：
 * 1) 同一文件被插入两次的元素，保留靠前的那个；
 * 2) 没有任何 URL 的图片元素（会渲染成空白）直接标记删除。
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
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const id = process.argv[2] ?? "dadf8fda-1c19-4560-917f-9febbc0567b4";
const { data } = await admin.from("canvases").select("content").eq("id", id).single();
const content = (data?.content ?? {}) as any;
const files = (content.files ?? {}) as Record<string, any>;

const urlOf = (fileId: unknown) => {
  const f = files[String(fileId ?? "")];
  return String(f?.storageUrl ?? f?.dataURL ?? "");
};

const seen = new Set<string>();
const killed: string[] = [];
const elements = (content.elements ?? []).map((el: any) => {
  if (el.type !== "image" || el.isDeleted) return el;
  const url = urlOf(el.fileId);
  if (!url) {
    killed.push(`${String(el.id).slice(0, 8)} 无URL`);
    return { ...el, isDeleted: true };
  }
  if (seen.has(url)) {
    killed.push(`${String(el.id).slice(0, 8)} 重复`);
    return { ...el, isDeleted: true };
  }
  seen.add(url);
  return el;
});

const { error } = await admin
  .from("canvases")
  .update({ content: { ...content, elements } })
  .eq("id", id);
console.log(`清理 ${killed.length} 个: ${killed.join(", ") || "无"}${error ? ` | 失败 ${error.message}` : ""}`);

const visible = elements.filter((e: any) => e.type === "image" && !e.isDeleted);
console.log(`剩余可见图片 ${visible.length}`);
for (const el of visible) console.log(`  ${String(el.id).slice(0, 8)} ${urlOf(el.fileId).slice(-46)}`);