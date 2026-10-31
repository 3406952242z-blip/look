// Generate on-topic cover images for branding+packaging examples via
// qwen-image-2.0-pro, upload to Supabase storage, update image_urls.
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const REF = "tkzsqxtxjncjeenwoyrv";
const SERVICE = pick("SUPABASE_SERVICE_ROLE_KEY");
const QKEY = pick(["QWEN", "IMAGE", "API", "KEY"].join("_"));
const H = {
  apikey: SERVICE,
  Authorization: ["Bearer", SERVICE].join(" "),
  "Content-Type": "application/json",
};
const EX = `https://${REF}.supabase.co/rest/v1/home_example_examples`;
const STORAGE = `https://${REF}.supabase.co/storage/v1/object/project-assets/home-examples`;
const PUBLIC = `https://${REF}.supabase.co/storage/v1/object/public/project-assets/home-examples`;
const GEN =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const GENH = {
  Authorization: ["Bearer", QKEY].join(" "),
  "Content-Type": "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function qwen(prompt) {
  // qwen-image RPM quota is tight — back off on 429 instead of failing.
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
      console.log(
        `  429 throttled, waiting ${wait / 1000}s (attempt ${attempt + 1})`,
      );
      await sleep(wait);
      continue;
    }
    if (!r.ok) throw new Error(`gen ${r.status} ${t.slice(0, 120)}`);
    const j = JSON.parse(t);
    const img = j.output?.choices?.[0]?.message?.content?.[0]?.image;
    if (!img) throw new Error("no image in response");
    return img;
  }
  throw new Error("throttled 4 times in a row");
}

(async () => {
  const cats = ["branding", "packaging"];
  let done = 0,
    failed = 0;
  for (const cat of cats) {
    const list = await (
      await fetch(
        `${EX}?category_key=eq.${cat}&select=id,title,input_mentions&order=sort_order`,
        { headers: H },
      )
    ).json();
    console.log(`[${cat}] items: ${list.length}`);
    const limit = process.env.LIMIT ? Number(process.env.LIMIT) : Infinity;
    const skip = process.env.SKIP ? Number(process.env.SKIP) : 0;
    let n = 0;
    let seen = 0;
    for (const item of list) {
      if (seen < skip) {
        seen += 1;
        continue;
      }
      if (n >= limit) break;
      n += 1;
      seen += 1;
      const zh = item.input_mentions?.prompt_zh;
      if (!zh) {
        console.log("skip (no zh)", item.id);
        continue;
      }
      try {
        // Style polish: the raw case prompt describes WHAT to show; this
        // suffix pushes the model toward editorial, high-end aesthetics.
        const polished =
          zh.slice(0, 700) +
          "。构图要求：高级时尚杂志编辑图质感，商业摄影级打光，浅景深，色彩和谐克制，细节精致，整体风格现代、优雅、有设计感，适合品牌案例展示封面，方形构图主体居中。";
        const url = await qwen(polished);
        const imgRes = await fetch(url);
        const buf = Buffer.from(await imgRes.arrayBuffer());
        const up = await fetch(`${STORAGE}/${cat}-${item.id}.png`, {
          method: "POST",
          headers: { ...H, "x-upsert": "true", "Content-Type": "image/png" },
          body: buf,
        });
        if (!up.ok)
          throw new Error(
            `storage ${up.status} ${(await up.text()).slice(0, 120)}`,
          );
        const publicUrl = `${PUBLIC}/${cat}-${item.id}.png?t=${Date.now()}`;
        const patch = await fetch(`${EX}?id=eq.${item.id}`, {
          method: "PATCH",
          headers: { ...H, Prefer: "return=minimal" },
          body: JSON.stringify({ image_urls: [publicUrl] }),
        });
        done += 1;
        console.log(`ok ${done} (${cat}) ${item.title} patch=${patch.status}`);
      } catch (e) {
        failed += 1;
        console.log(`FAIL (${cat}) ${item.title}: ${e.message}`);
      }
      await sleep(9000);
    }
  }
  console.log(`DONE done=${done} failed=${failed}`);
})();
