// Generate on-topic covers for home_discovery_cases via qwen-image-2.0-pro.
// Usage: SKIP=0 LIMIT=15 node gen_discovery_covers.cjs [category]
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const S = pick("SUPABASE_SERVICE_ROLE_KEY");
const REF = "tkzsqxtxjncjeenwoyrv";
const QKEY = pick(["QWEN", "IMAGE", "API", "KEY"].join("_"));
const H = {
  apikey: S,
  Authorization: ["Bearer", S].join(" "),
  "Content-Type": "application/json",
};
const CASES = `https://${REF}.supabase.co/rest/v1/home_discovery_cases`;
const STORAGE = `https://${REF}.supabase.co/storage/v1/object/project-assets/discovery-covers`;
const PUBLIC = `https://${REF}.supabase.co/storage/v1/object/public/project-assets/discovery-covers`;
const GEN =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const GENH = {
  Authorization: ["Bearer", QKEY].join(" "),
  "Content-Type": "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function qwen(prompt) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(GEN, {
      method: "POST",
      headers: GENH,
      body: JSON.stringify({
        model: "qwen-image-2.0-pro",
        input: { messages: [{ role: "user", content: [{ text: prompt }] }] },
        parameters: { size: "1024*1024", n: 1 },
      }),
    });
    const t = await r.text();
    if (r.status === 429) {
      const wait = 25000 * (attempt + 1);
      console.log(`  429, wait ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    if (!r.ok) throw new Error(`gen ${r.status} ${t.slice(0, 120)}`);
    const j = JSON.parse(t);
    const img = j.output?.choices?.[0]?.message?.content?.[0]?.image;
    if (!img) throw new Error("no image");
    return img;
  }
  throw new Error("throttled 4x");
}

(async () => {
  const cat = process.argv[2] || "branding-design";
  const limit = process.env.LIMIT ? Number(process.env.LIMIT) : Infinity;
  const skip = process.env.SKIP ? Number(process.env.SKIP) : 0;
  const list = await (
    await fetch(
      `${CASES}?category_key=eq.${cat}&select=id,title,seed_prompt&order=sort_order`,
      { headers: H },
    )
  ).json();
  console.log(`[${cat}] ${list.length} cases, skip=${skip} limit=${limit}`);
  let n = 0,
    seen = 0,
    done = 0,
    failed = 0;
  for (const item of list) {
    if (seen < skip) {
      seen += 1;
      continue;
    }
    if (n >= limit) break;
    n += 1;
    seen += 1;
    if (!item.seed_prompt) continue;
    const polished =
      item.seed_prompt.slice(0, 700) +
      "。构图要求：高级时尚杂志编辑图质感，商业摄影级打光，浅景深，色彩和谐克制，细节精致，现代优雅有设计感，适合灵感案例封面展示，方形构图主体居中。";
    try {
      const url = await qwen(polished);
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
      const up = await fetch(`${STORAGE}/${cat}-${item.id}.png`, {
        method: "POST",
        headers: { ...H, "x-upsert": "true", "Content-Type": "image/png" },
        body: buf,
      });
      if (!up.ok) throw new Error(`storage ${up.status}`);
      const publicUrl = `${PUBLIC}/${cat}-${item.id}.png?t=${Date.now()}`;
      const patch = await fetch(`${CASES}?id=eq.${item.id}`, {
        method: "PATCH",
        headers: { ...H, Prefer: "return=minimal" },
        body: JSON.stringify({ cover_image_url: publicUrl }),
      });
      done += 1;
      console.log(`ok ${done} ${item.title} patch=${patch.status}`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL ${item.title}: ${e.message}`);
    }
    await sleep(9000);
  }
  console.log(`DONE done=${done} failed=${failed}`);
})();
