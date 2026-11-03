/**
 * 把画布 content 里内联的 base64 图片搬到 Storage。
 *
 * 为什么需要一次性回填：上线时那段外置逻辑一直失败（用户端上传被 RLS 拒绝、上传错误又
 * 被 catch 成"优雅降级"），所以历史行里全是 2.2MB 上下的 base64。只修保存路径不够 ——
 * 老数据不搬家，打开画布和打开分享链接还是十几秒。
 *
 * 幂等：已经是 oss:// 标记或 storageUrl 的跳过一个字节都不动，重复跑没有副作用。
 * revision 会 +1，免得别的标签页拿着旧 revision 把内容覆盖回去。
 */
import { createClient } from "@supabase/supabase-js";

const BUCKET = "project-assets";
const MARKER = "oss://";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
const admin = createClient(url, key);

const extOf = (mime) =>
  ({
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
  })[mime] ?? "png";

function parseDataURL(dataURL) {
  const comma = dataURL.indexOf(",");
  const header = dataURL.slice(0, comma);
  const mime =
    header.slice(header.indexOf(":") + 1, header.indexOf(";")) || "image/png";
  return { buffer: Buffer.from(dataURL.slice(comma + 1), "base64"), mime };
}

const dryRun = process.argv.includes("--dry-run");

const { data: canvases, error } = await admin
  .from("canvases")
  .select("id, revision, content, project_id")
  .order("updated_at", { ascending: false });
if (error) {
  console.error("读画布失败:", error.message);
  process.exit(1);
}

let touched = 0;
let savedBytes = 0;

for (const canvas of canvases ?? []) {
  const content = canvas.content ?? {};
  const files = content.files ?? {};
  const pending = Object.entries(files).filter(
    ([, file]) =>
      typeof file?.dataURL === "string" && file.dataURL.startsWith("data:"),
  );
  if (pending.length === 0) continue;

  const before = JSON.stringify(content).length;
  const nextFiles = { ...files };
  let failed = 0;

  for (const [fileId, file] of pending) {
    const { buffer, mime } = parseDataURL(file.dataURL);
    const objectPath = `canvas-files/legacy/${canvas.id}/${fileId}.${extOf(mime)}`;
    if (dryRun) {
      console.log(
        `  [dry] ${fileId} ${(buffer.length / 1024) | 0}KB → ${objectPath}`,
      );
      continue;
    }
    const { error: upErr } = await admin.storage
      .from(BUCKET)
      .upload(objectPath, buffer, { contentType: mime, upsert: true });
    if (upErr) {
      failed += 1;
      console.log(`  ✗ ${fileId}: ${upErr.message}`);
      continue;
    }
    nextFiles[fileId] = {
      ...file,
      dataURL: `${MARKER}${BUCKET}/${objectPath}`,
    };
  }

  if (failed > 0) {
    console.log(`跳过 ${canvas.id}：${failed} 张没上传成功，整行不动`);
    continue;
  }

  const nextContent = { ...content, files: nextFiles };
  const after = JSON.stringify(nextContent).length;
  if (dryRun) {
    console.log(
      `${canvas.id}: ${(before / 1024 / 1024).toFixed(2)}MB → ${(after / 1024).toFixed(0)}KB（干跑）`,
    );
    continue;
  }

  const { error: updErr } = await admin
    .from("canvases")
    .update({ content: nextContent, revision: (canvas.revision ?? 0) + 1 })
    .eq("id", canvas.id);
  if (updErr) {
    console.log(`✗ 写回失败 ${canvas.id}: ${updErr.message}`);
    continue;
  }
  touched += 1;
  savedBytes += before - after;
  console.log(
    `${canvas.id}: ${(before / 1024 / 1024).toFixed(2)}MB → ${(after / 1024).toFixed(0)}KB，搬了 ${pending.length} 张`,
  );
}

console.log(
  `\n完成：${touched} 张画布回填，行内容合计少了 ${(savedBytes / 1024 / 1024).toFixed(1)}MB`,
);
