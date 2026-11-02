/**
 * 审计：每张画布现在引用的图片是 clean 还是 legacy。
 * 输出 JSON 到 stdout，方便别的脚本接着处理。
 */
import { createClient } from "@supabase/supabase-js";

const s = createClient(
  process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

const { data } = await s
  .from("canvases")
  .select("id,name,content")
  .order("updated_at", { ascending: false });

const out = [];
for (const c of data ?? []) {
  const files = (c.content && c.content.files) || {};
  out.push({
    id: c.id,
    name: c.name,
    files: Object.entries(files).map(([k, v]) => ({
      id: k,
      ref: v.dataURL || v.storageUrl || "",
    })),
  });
}
console.log(JSON.stringify(out));