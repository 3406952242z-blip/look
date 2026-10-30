/**
 * 验证元素 id → 参考图的解析：拿画布上现有的图片元素 id 试，应返回 data: 开头的真图。
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { resolveCanvasImageRefs } from "../apps/server/src/agent/tools/image-generate.ts";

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
const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
const els = ((data?.content as any)?.elements ?? []) as any[];
const imageEl = els.find((e) => e.type === "image" && !e.isDeleted);
if (!imageEl) throw new Error("画布上没有图片元素可测");

console.log(`用元素 ${String(imageEl.id).slice(0, 10)} 当参考图`);

const resolved = await resolveCanvasImageRefs(admin as never, canvasId, [
  String(imageEl.id),
  "https://example.com/already-a-url.png",
  "nonexistent-element-id",
]);

console.log(`解析出 ${resolved.length} 个（元素 id 1 个 + 已有 URL 1 个 + 无效 id 被丢弃）`);
for (const ref of resolved) {
  console.log(`  ${ref.slice(0, 32)}… 长度 ${(ref.length / 1024).toFixed(0)}KB`);
}
console.log(
  resolved.length === 2 && resolved.some((r) => r.startsWith("data:"))
    ? "✅ 元素 id 能解析成参考图"
    : "❌ 解析没生效",
);