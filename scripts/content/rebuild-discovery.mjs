// Rebuild the 7 stale discovery categories: 15 cards each, unique editorial
// cover + a real commercial brief. Deletes the leftover duplicate rows.
//   node --env-file=.env.local rebuild-discovery.mjs [--covers-only] [--skip-covers]
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DS_KEY = process.env.QWEN_IMAGE_API_KEY;
const H = {
  apikey: KEY,
  Authorization: ["Bearer", KEY].join(" "),
  "Content-Type": "application/json",
};
const DS =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const STATE_DIR =
  process.env.STATE_DIR || fileURLToPath(new URL("./state/", import.meta.url));
const PROGRESS = `${STATE_DIR}/discovery-rebuild.jsonl`;
const CONCURRENCY = Number(process.env.CONCURRENCY || 3);
const GAP_MS = Number(process.env.GAP_MS || 1200);
const MODEL = process.env.IMG_MODEL || "qwen-image-2.1-pro";
const skipCovers = process.argv.includes("--skip-covers");
if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });

// One house art direction (probe A, the 9/10 editorial route).
const STYLE =
  "Editorial design-magazine aesthetic for a professional design portfolio cover. Subject: %SUBJECT%. Composition: single flat accent colour block, generous negative space, warm-neutral seamless background, one soft realistic shadow, strict Swiss grid, high-end agency case-study feel, crisp rendering, absolutely no text or lettering in the image, square 1:1 framing.";

const content = {};
for (const f of ["content-batch1.json", "content-batch2.json"]) {
  const j = JSON.parse(
    readFileSync(fileURLToPath(new URL(`./${f}`, import.meta.url)), "utf8"),
  );
  Object.assign(content, j);
}

const done = new Set();
if (existsSync(PROGRESS)) {
  for (const line of readFileSync(PROGRESS, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r.ok) done.add(r.key);
    } catch {
      /* ignore */
    }
  }
}

async function rest(path, init = {}) {
  const r = await fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: { ...H, ...(init.headers || {}) },
    signal: AbortSignal.timeout(60000),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}

async function genCover(subject) {
  const prompt = STYLE.replace("%SUBJECT%", subject);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(DS, {
      method: "POST",
      headers: {
        Authorization: ["Bearer", DS_KEY].join(" "),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        input: { messages: [{ role: "user", content: [{ text: prompt }] }] },
        parameters: { size: "1024*1024", n: 1, watermark: false },
      }),
      signal: AbortSignal.timeout(240000),
    });
    const j = await r.json();
    const url = j.output?.choices?.[0]?.message?.content?.find(
      (c) => c.image,
    )?.image;
    if (url) {
      const img = await fetch(url, { signal: AbortSignal.timeout(180000) });
      return Buffer.from(await img.arrayBuffer());
    }
    const msg = JSON.stringify(j).slice(0, 160);
    if (attempt === 3) throw new Error(msg);
    await new Promise((res) => setTimeout(res, 8000 * attempt));
  }
}

async function upload(category, idx, buf) {
  const path = `discovery-covers/${category}-${category}-${String(idx).padStart(2, "0")}.png`;
  const r = await fetch(`${SUPA}/storage/v1/object/project-assets/${path}`, {
    method: "POST",
    headers: {
      apikey: KEY,
      Authorization: ["Bearer", KEY].join(" "),
      "Content-Type": "image/png",
      "x-upsert": "true",
    },
    body: buf,
    signal: AbortSignal.timeout(180000),
  });
  if (!r.ok)
    throw new Error(`upload ${r.status} ${(await r.text()).slice(0, 120)}`);
  return `${SUPA}/storage/v1/object/public/project-assets/${path}?t=${Date.now()}`;
}

// --- 1) rewrite rows (title + brief), keep 15, delete the rest
for (const [category, items] of Object.entries(content)) {
  const existing = await rest(
    `home_discovery_cases?select=id,sort_order&category_key=eq.${category}&order=sort_order`,
  );
  const rows = existing.body ?? [];
  console.log(`[${category}] 现有 ${rows.length} 条 → 目标 ${items.length} 条`);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const patch = {
      title: item.title,
      seed_prompt: item.brief,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    if (rows[i]) {
      await rest(`home_discovery_cases?id=eq.${rows[i].id}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
    } else {
      await rest("home_discovery_cases", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify([
          {
            ...patch,
            category_key: category,
            sort_order: i + 1,
            author_name: "Look Studio",
            view_count: 0,
            like_count: 0,
          },
        ]),
      });
    }
  }

  const extra = rows.slice(items.length);
  if (extra.length) {
    const ids = extra.map((r) => r.id).join(",");
    const del = await rest(`home_discovery_cases?id=in.(${ids})`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    console.log(`  删除多余 ${extra.length} 条 -> ${del.status}`);
  }
}

// --- 2) covers
if (!skipCovers) {
  const jobs = [];
  for (const [category, items] of Object.entries(content)) {
    items.forEach((item, i) =>
      jobs.push({
        key: `${category}-${i + 1}`,
        category,
        idx: i + 1,
        subject: item.prompt_en,
        title: item.title,
      }),
    );
  }
  const todo = jobs.filter((j) => !done.has(j.key));
  console.log(
    `\n封面：共 ${jobs.length}，已完成 ${jobs.length - todo.length}，本轮 ${todo.length}，并发 ${CONCURRENCY}`,
  );

  let cursor = 0;
  let ok = 0;
  let fail = 0;

  async function worker(id) {
    for (;;) {
      const i = cursor++;
      if (i >= todo.length) return;
      const job = todo[i];
      const t0 = Date.now();
      try {
        const buf = await genCover(job.subject);
        const url = await upload(job.category, job.idx, buf);
        await rest(
          `home_discovery_cases?category_key=eq.${job.category}&sort_order=eq.${job.idx}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ cover_image_url: url }),
          },
        );
        ok++;
        appendFileSync(
          PROGRESS,
          `${JSON.stringify({ key: job.key, ok: true, ms: Date.now() - t0 })}\n`,
        );
        console.log(`ok  ${job.key} ${Date.now() - t0}ms  ${job.title}`);
      } catch (e) {
        fail++;
        appendFileSync(
          PROGRESS,
          `${JSON.stringify({ key: job.key, ok: false, error: String(e.message).slice(0, 160) })}\n`,
        );
        console.log(`ERR ${job.key} ${String(e.message).slice(0, 120)}`);
      }
      await new Promise((r) => setTimeout(r, GAP_MS));
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)));
  console.log(`\n封面完成 ok=${ok} fail=${fail}`);
}

// --- 3) report
const report = await rest(
  "home_discovery_cases?select=category_key,cover_image_url&limit=1000",
);
const byCat = {};
for (const r of report.body ?? []) byCat[r.category_key] ??= [];
byCat[r.category_key].push(r.cover_image_url);
for (const [k, v] of Object.entries(byCat).sort()) {
  console.log(
    `${k.padEnd(20)} n=${String(v.length).padStart(2)} uniq_covers=${new Set(v).size}`,
  );
}
