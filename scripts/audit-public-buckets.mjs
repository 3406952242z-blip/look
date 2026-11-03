// 审计探针：公开桶到底暴露了多少东西，匿名能不能直接下载。
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const buckets = (await admin.storage.listBuckets()).data ?? [];
const pub = buckets.filter((b) => b.public).map((b) => b.name);
console.log("公开桶:", pub.join(", "));

for (const name of pub) {
  let total = 0;
  for (let page = 0; page < 10; page++) {
    const { data } = await admin.storage.from(name).list("", {
      limit: 1000,
      offset: page * 1000,
      sortBy: { column: "name", order: "asc" },
    });
    if (!data?.length) break;
    total += data.length;
    if (data.length < 1000) break;
  }
  // 顶层条目常是「文件夹」，直接拼 URL 会 400；再往下钻一层找真文件
  const top =
    (await admin.storage.from(name).list("", { limit: 5 })).data ?? [];
  let sample = top.find((x) => x.id)?.name;
  for (const dir of top.filter((x) => !x.id).slice(0, 3)) {
    const inner =
      (await admin.storage.from(name).list(dir.name, { limit: 5 })).data ?? [];
    const file = inner.find((x) => x.id);
    if (file) {
      sample = `${dir.name}/${file.name}`;
      break;
    }
  }
  let anonStatus = "n/a";
  if (sample) {
    const anonKey =
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const res = await fetch(
      `${url}/storage/v1/object/public/${name}/${sample}`,
      { headers: anonKey ? { apikey: anonKey } : {} },
    );
    anonStatus = `${res.status} ${res.headers.get("content-type") ?? ""}`;
  }
  console.log(
    `  ${name.padEnd(16)} 对象数 ${String(total).padEnd(6)} 示例 ${sample ?? "-"} → 匿名 GET ${anonStatus}`,
  );
}
