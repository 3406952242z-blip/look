/**
 * 验证插入前查重：同一张图连插两次，第二次必须直接返回已有元素，画布元素数不变。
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
const objectPath =
  "caf4b604-9394-478e-807c-06db347619e2/generated/1793342315612-225d262f-a7f2-4221-86a5-c5446db13c18.png";

const count = async () => {
  const { data } = await admin.from("canvases").select("content").eq("id", canvasId).single();
  const els = ((data?.content as any)?.elements ?? []) as any[];
  return els.filter((e) => e.type === "image" && !e.isDeleted).length;
};

const before = await count();
const opts = { canvasId, bucket: "workspace-assets", objectPath, width: 1024, height: 1024, mimeType: "image/jpeg" };

const first = await insertImageElement(admin as never, opts);
const second = await insertImageElement(admin as never, opts);
const after = await count();

console.log(`第一次: ${first.elementId}`);
console.log(`第二次: ${second.elementId}`);
console.log(`元素数 ${before} → ${after}`);
console.log(
  first.elementId === second.elementId && before === after
    ? "✅ 去重生效：第二次没有新元素"
    : "❌ 还是插进去了",
);