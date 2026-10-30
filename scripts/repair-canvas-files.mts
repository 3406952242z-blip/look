/**
 * 修复只存了 storageUrl 的图片文件条目：下载回来、内嵌成 dataURL。
 *
 * 背景见 canvas-element-writer：workspace-assets 是私有桶，public URL 取不到图，
 * Excalidraw 的 src 无效就渲染成灰框。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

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

const canvasIds = process.argv.slice(2);
const targets =
  canvasIds.length > 0
    ? canvasIds
    : ["dadf8fda-1c19-4560-917f-9febbc0567b4"];

/** 从 storage URL 里拆出桶名和对象路径 */
function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+?)(?:\?|$)/);
  if (!m) return null;
  return { bucket: m[1], path: decodeURIComponent(m[2]) };
}

for (const canvasId of targets) {
  const { data, error } = await admin.from("canvases").select("content").eq("id", canvasId).single();
  if (error || !data) {
    console.log(`${canvasId.slice(0, 8)} 读取失败: ${error?.message}`);
    continue;
  }
  const content = (data.content ?? {}) as any;
  const files = (content.files ?? {}) as Record<string, any>;
  let fixed = 0;
  let failed = 0;

  for (const [fileId, file] of Object.entries(files)) {
    // 注意：dataURL 字段里可能躺着一个 http 地址——客户端保存时把 storageUrl 塞进了
    // dataURL，而那个地址指向私有桶，Excalidraw 拿到的 src 取不到图，画布上就是灰框。
    // 所以判据是「是不是 data: 开头」，不是「字段在不在」。
    const current = String(file?.dataURL ?? "");
    if (current.startsWith("data:")) {
      // 已经是内嵌，但可能太大（2MB 的 PNG 会让整行 JSON 到几 MB）→ 缩一版。
      if (current.length > 600_000) {
        try {
          const [, mime, b64] = current.match(/^data:([^;]+);base64,(.*)$/) ?? [];
          if (!b64) throw new Error("dataURL 解析失败");
          const shrunk = await sharp(Buffer.from(b64, "base64"))
            .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 82 })
            .toBuffer();
          files[fileId] = {
            ...file,
            dataURL: `data:image/jpeg;base64,${shrunk.toString("base64")}`,
          };
          fixed++;
          console.log(
            `  ${fileId.slice(0, 8)} 压缩 ${(current.length / 1024).toFixed(0)}KB → ${(shrunk.length / 1024).toFixed(0)}KB (${mime})`,
          );
        } catch (err) {
          console.log(`  ${fileId.slice(0, 8)} 压缩失败: ${(err as Error).message}`);
          failed++;
        }
      }
      continue;
    }
    const src = current || String(file?.storageUrl ?? "");
    if (!src) {
      console.log(`  ${fileId.slice(0, 8)} 既无 dataURL 也无 storageUrl —— 只能留着`);
      continue;
    }
    const parsed = parseStorageUrl(src);
    if (!parsed) {
      console.log(`  ${fileId.slice(0, 8)} URL 认不出: ${src.slice(0, 60)}`);
      failed++;
      continue;
    }
    const { data: blob, error: dlError } = await admin.storage
      .from(parsed.bucket)
      .download(parsed.path);
    if (dlError || !blob) {
      console.log(`  ${fileId.slice(0, 8)} 下载失败 ${parsed.bucket}: ${dlError?.message}`);
      failed++;
      continue;
    }
    const buffer = Buffer.from(await blob.arrayBuffer());
    const mime = file.mimeType ?? blob.type ?? "image/png";
    files[fileId] = {
      ...file,
      dataURL: `data:${mime};base64,${buffer.toString("base64")}`,
    };
    fixed++;
    console.log(`  ${fileId.slice(0, 8)} 内嵌完成 ${(buffer.length / 1024).toFixed(0)}KB`);
  }

  if (fixed > 0) {
    const { error: upError } = await admin
      .from("canvases")
      .update({ content: { ...content, files } })
      .eq("id", canvasId);
    console.log(`${canvasId.slice(0, 8)} 修好 ${fixed} 个${failed ? `（失败 ${failed}）` : ""}${upError ? ` 写入失败: ${upError.message}` : ""}`);
  } else {
    console.log(`${canvasId.slice(0, 8)} 无需修复（失败 ${failed}）`);
  }
}