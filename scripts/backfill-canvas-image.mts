/**
 * 把已成功但没被写进画布的图片任务补进去。
 *
 * 存在的理由：agent 侧同步轮询超时后不会回来取结果，产物只停在 Storage。用 worker 现在
 * 走的那条落图路径（insertImageElement）补一次，既是数据修复，也是对修复本身的验证。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  bucketFromSignedUrl,
  insertImageElement,
} from "../apps/server/src/features/canvas/canvas-element-writer.ts";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .flatMap((m) => (m ? [[m[1], m[2].replace(/^["']|["']$/g, "")] as [string, string]] : [])),
);

const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } },
);

const { data: jobs, error } = await admin
  .from("background_jobs")
  .select("id,canvas_id,status,result,created_at,job_type")
  .eq("job_type", "image_generation")
  .order("created_at", { ascending: false })
  .limit(5);
if (error) throw new Error(`image_jobs: ${error.message}`);

for (const job of jobs ?? []) {
  const result = (job.result ?? {}) as Record<string, unknown>;
  const objectPath = typeof result.object_path === "string" ? result.object_path : null;
  console.log(
    `${job.created_at} ${job.status} canvas=${String(job.canvas_id ?? "-").slice(0, 8)} path=${String(objectPath ?? "-").slice(0, 46)}`,
  );
  if (job.status !== "succeeded" || !objectPath || !job.canvas_id) continue;

  const { data: canvas } = await admin
    .from("canvases")
    .select("content")
    .eq("id", job.canvas_id)
    .single();
  const elements = ((canvas?.content as { elements?: unknown[] } | null)?.elements ?? []) as unknown[];
  if (JSON.stringify(elements).includes(objectPath)) {
    console.log(`  已在画布上（${elements.length} 个元素），跳过`);
    continue;
  }

  const inserted = await insertImageElement(admin as never, {
    canvasId: job.canvas_id,
    bucket:
      bucketFromSignedUrl(
        typeof result.signed_url === "string" ? result.signed_url : undefined,
      ) ?? "workspace-assets",
    objectPath,
    width: Number(result.width ?? 1024),
    height: Number(result.height ?? 1024),
    mimeType: typeof result.mime_type === "string" ? result.mime_type : "image/png",
  });
  console.log(`  已补入画布：element ${inserted.elementId ?? "?"}`);
}