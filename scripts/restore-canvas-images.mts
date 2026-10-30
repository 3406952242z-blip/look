/**
 * 按任务记录把丢掉的图补回画布。
 *
 * 为什么要单独写：文件条目现在存的是内嵌 dataURL，Object 路径不在画布 JSON 里了，
 * 靠「JSON 里有没有这个路径」判断重复会失效（永远判定为没有 → 重复插入）。
 * 所以这里显式指定任务 id，插一次，然后报告可见图片数。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { insertImageElement } from "../apps/server/src/features/canvas/canvas-element-writer.ts";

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

const canvasId = "dadf8fda-1c19-4560-917f-9febbc0567b4";
const jobIds = process.argv.slice(2);
if (jobIds.length === 0) throw new Error("用法: tsx scripts/restore-canvas-images.mts <jobId...>");

for (const jobPrefix of jobIds) {
  // uuid 列上不能直接用 LIKE，取回来在 JS 里比前缀。
  const { data: jobs } = await admin
    .from("background_jobs")
    .select("id,result,status")
    .eq("canvas_id", canvasId)
    .eq("job_type", "image_generation")
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(20);
  const job = ((jobs ?? []) as any[]).find((j) => String(j.id).startsWith(jobPrefix));
  if (!job) {
    console.log(`${jobPrefix} 找不到成功的任务`);
    continue;
  }
  const result = (job.result ?? {}) as Record<string, unknown>;
  const objectPath = String(result.object_path ?? "");
  const signedUrl = String(result.signed_url ?? "");
  const bucket = signedUrl.match(/\/object\/(?:public|sign|authenticated)\/([^/]+)\//)?.[1];
  if (!objectPath) {
    console.log(`${jobPrefix} 没有 object_path`);
    continue;
  }
  const inserted = await insertImageElement(admin as never, {
    canvasId,
    ...(bucket ? { bucket } : {}),
    objectPath,
    width: Number(result.width ?? 1024),
    height: Number(result.height ?? 1024),
    mimeType: typeof result.mime_type === "string" ? result.mime_type : "image/png",
  });
  console.log(`${jobPrefix} → element ${inserted.elementId}`);
}

const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
const content = (data?.content ?? {}) as any;
const els = (content.elements ?? []) as any[];
const files = (content.files ?? {}) as Record<string, any>;
const visible = els.filter((e) => e.type === "image" && !e.isDeleted);
const broken = visible.filter((e) => !files[String(e.fileId)]);
console.log(
  `可见图片 ${visible.length}，缺文件的 ${broken.length}，content ${(JSON.stringify(content).length / 1024).toFixed(0)}KB`,
);