import fs from "node:fs";
import path from "node:path";
/**
 * 把抹完水印的图发布到 Storage，并把画布行里的引用指过去。
 *
 * 为什么要换新路径：图片 URL 之前加了 `immutable` 缓存，同一个 URL 换内容浏览器
 * 七天都不理你。所以干净版放到 `canvas-files/clean/<canvasId>/<fileId>.<ext>`，
 * 行里的 oss:// 标记改过去 —— 旧 URL 自然作废，回滚就是把标记改回 legacy 路径。
 *
 * 文件名约定：`<canvasId>__<fileId>.<ext>`（dewatermark 脚本落盘就是这个名字）。
 */
import { createClient } from "@supabase/supabase-js";

const BUCKET = "project-assets";
const MARKER = "oss://";
const CLEAN_DIR =
  process.argv[2] ?? "D:/aaaaaaaaa/hermes/cache/scratch/clean-out";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
const admin = createClient(url, key);

const byCanvas = new Map();
for (const name of fs.readdirSync(CLEAN_DIR)) {
  if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) continue;
  const [canvasId, ...rest] = name.split("__");
  const fileId = rest.join("__").replace(/\.(png|jpg|jpeg|webp)$/i, "");
  if (!canvasId || !fileId) continue;
  byCanvas.set(canvasId, [...(byCanvas.get(canvasId) ?? []), { name, fileId }]);
}

let uploaded = 0;
let rowsPatched = 0;
for (const [canvasId, items] of byCanvas) {
  const { data: canvas, error } = await admin
    .from("canvases")
    .select("id, revision, content")
    .eq("id", canvasId)
    .maybeSingle();
  if (error || !canvas) {
    console.log(`✗ 读不到画布 ${canvasId}`);
    continue;
  }
  const content = canvas.content ?? {};
  const files = { ...(content.files ?? {}) };
  const patches = [];

  for (const { name, fileId } of items) {
    const ext = path.extname(name).slice(1).toLowerCase();
    const objectPath = `canvas-files/clean/${canvasId}/${fileId}.${ext}`;
    const buffer = fs.readFileSync(path.join(CLEAN_DIR, name));
    const mime =
      ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : "image/jpeg";
    const { error: upErr } = await admin.storage
      .from(BUCKET)
      .upload(objectPath, buffer, { contentType: mime, upsert: true });
    if (upErr) {
      console.log(`  ✗ 上传失败 ${fileId}: ${upErr.message}`);
      continue;
    }
    uploaded += 1;
    if (!files[fileId]) continue; // 画布里没这个文件（历史残留），上传了也不改引用
    files[fileId] = {
      ...files[fileId],
      dataURL: `${MARKER}${BUCKET}/${objectPath}`,
      storageUrl: undefined,
    };
    patches.push(fileId);
  }

  if (patches.length === 0) continue;
  const { error: updErr } = await admin
    .from("canvases")
    .update({
      content: { ...content, files },
      revision: (canvas.revision ?? 0) + 1,
    })
    .eq("id", canvasId);
  if (updErr) {
    console.log(`✗ 写回失败 ${canvasId}: ${updErr.message}`);
    continue;
  }
  rowsPatched += patches.length;
  console.log(`✓ ${canvasId}: ${patches.length} 张指向新路径`);
}

console.log(`\n上传 ${uploaded} 个对象，改写 ${rowsPatched} 处引用`);
