/**
 * 画布审计 + 修复。
 *
 * 做三件事：
 * 1) 打印最近画布的元素数量，并按 storageUrl 找出重复的图片元素；
 * 2) 把成功了却没落进画布的图片任务补进去（只补指定画布）；
 * 3) 重复的图片元素保留第一个，其余标记 isDeleted（不物理删除，可撤销）。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  bucketFromSignedUrl,
  insertImageElement,
} from "../apps/server/src/features/canvas/canvas-element-writer.ts";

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

/** 目标画布：当前项目那个 */
const TARGET_CANVAS = process.argv[2] ?? "dadf8fda-1c19-4560-917f-9febbc0567b4";

// ── 1. 审计 ────────────────────────────────────────────────────
const { data: canvases } = await admin
  .from("canvases")
  .select("id,name,content,updated_at")
  .order("updated_at", { ascending: false })
  .limit(4);

console.log("=== 画布审计 ===");
for (const c of canvases ?? []) {
  const content = (c.content ?? {}) as {
    elements?: Array<Record<string, any>>;
    files?: Record<string, { storageUrl?: string; dataURL?: string }>;
  };
  const els = content.elements ?? [];
  const imgs = els.filter((e) => e.type === "image" && !e.isDeleted);
  const refs = imgs.map((e) =>
    String(content.files?.[String(e.fileId)]?.storageUrl ?? content.files?.[String(e.fileId)]?.dataURL ?? "").slice(-46),
  );
  const dupes = refs.length - new Set(refs).size;
  console.log(
    `${String(c.id).slice(0, 8)} ${c.name} | 元素 ${els.length} | 图片 ${imgs.length} | 重复 ${dupes} | ${c.updated_at}`,
  );
}

// ── 2. 补图：目标画布上成功但没落地的任务 ──────────────────────────
console.log(`\n=== 补图 ${TARGET_CANVAS.slice(0, 8)} ===`);
const { data: jobs } = await admin
  .from("background_jobs")
  .select("id,result,status,created_at")
  .eq("job_type", "image_generation")
  .eq("canvas_id", TARGET_CANVAS)
  .eq("status", "succeeded")
  .order("created_at", { ascending: false })
  .limit(8);

for (const job of jobs ?? []) {
  const result = (job.result ?? {}) as Record<string, unknown>;
  const objectPath = typeof result.object_path === "string" ? result.object_path : null;
  if (!objectPath) continue;

  const { data: canvas } = await admin
    .from("canvases")
    .select("content")
    .eq("id", TARGET_CANVAS)
    .single();
  const content = (canvas?.content ?? {}) as { elements?: unknown[]; files?: Record<string, any> };
  const already = JSON.stringify(content).includes(objectPath);
  if (already) {
    console.log(`  ${job.id.slice(0, 8)} 已在画布上，跳过`);
    continue;
  }

  const inserted = await insertImageElement(admin as never, {
    canvasId: TARGET_CANVAS,
    bucket: bucketFromSignedUrl(
      typeof result.signed_url === "string" ? result.signed_url : undefined,
    ),
    objectPath,
    width: Number(result.width ?? 1024),
    height: Number(result.height ?? 1024),
    mimeType: typeof result.mime_type === "string" ? result.mime_type : "image/png",
  });
  console.log(`  ${job.id.slice(0, 8)} 已补入：${inserted.elementId}`);
}

// ── 3. 去重：同一引用只留第一个 ──────────────────────────────────
console.log("\n=== 去重 ===");
const { data: after } = await admin
  .from("canvases")
  .select("id,name,content")
  .order("updated_at", { ascending: false })
  .limit(4);

for (const c of after ?? []) {
  const content = (c.content ?? {}) as {
    elements?: Array<Record<string, any>>;
    files?: Record<string, { storageUrl?: string }>;
  };
  const els = content.elements ?? [];
  const seen = new Set<string>();
  let killed = 0;
  const next = els.map((el) => {
    if (el.type !== "image" || el.isDeleted) return el;
    const ref = String(content.files?.[String(el.fileId)]?.storageUrl ?? "");
    if (!ref) return el;
    if (seen.has(ref)) {
      killed++;
      return { ...el, isDeleted: true };
    }
    seen.add(ref);
    return el;
  });
  if (killed === 0) continue;
  const { error } = await admin
    .from("canvases")
    .update({ content: { ...content, elements: next } })
    .eq("id", c.id);
  console.log(
    `${String(c.id).slice(0, 8)} ${c.name} 标记重复 ${killed} 个${error ? ` 失败: ${error.message}` : ""}`,
  );
}