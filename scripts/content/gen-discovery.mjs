// Resumable cover pipeline for home_discovery_cases.
// Generates a cover with qwen-image, uploads to Supabase storage, upserts the case row.
// Usage: node --env-file=D:/aaaaaaaaa/ALOOK/.env.local gen-discovery.mjs <categoryKey> <contentJson>
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const QWEN_KEY = process.env.QWEN_IMAGE_API_KEY;
const ENDPOINT =
  process.env.QWEN_IMAGE_BASE_URL?.trim() ||
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";

const AUTH = ["Bearer", KEY].join(" ");
const STATE_DIR =
  process.env.STATE_DIR ||
  new URL("./state/", import.meta.url).pathname.replace(/^\//, "");
if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });

const category = process.argv[2];
const contentFile = process.argv[3];
if (!category || !contentFile)
  throw new Error("args: <categoryKey> <contentJson>");
const items = JSON.parse(readFileSync(contentFile, "utf8"));
const progress = `${STATE_DIR}/${category}.jsonl`;

const STYLE =
  "。画面干净，单一主体居中，柔和棚拍光，浅色调背景，浅景深，高质感商业视觉；画面内不要出现任何文字、字母或 logo";

async function rest(path, init = {}) {
  const res = await fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: KEY,
      Authorization: AUTH,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const t = await res.text();
  if (!res.ok)
    throw new Error(`REST ${res.status} ${path}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

async function genImage(prompt) {
  let attempt = 0;
  for (;;) {
    attempt++;
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: ["Bearer", QWEN_KEY].join(" "),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.IMG_MODEL || "qwen-image-2.1-pro",
          input: { messages: [{ role: "user", content: [{ text: prompt }] }] },
          parameters: { size: "1024*1024", n: 1 },
        }),
        signal: AbortSignal.timeout(180000),
      });
      const text = await res.text();
      if (res.status === 429 || res.status >= 500)
        throw new Error(`retryable ${res.status}: ${text.slice(0, 120)}`);
      if (!res.ok)
        throw new Error(`fatal ${res.status}: ${text.slice(0, 200)}`);
      const url =
        JSON.parse(text).output?.choices?.[0]?.message?.content?.[0]?.image ??
        "";
      if (!url) throw new Error("no image in response");
      const bin = await fetch(url, { signal: AbortSignal.timeout(120000) });
      return {
        buf: Buffer.from(await bin.arrayBuffer()),
        type: bin.headers.get("content-type") || "image/png",
      };
    } catch (err) {
      if (attempt >= 4) throw err;
      const wait = 8000 * attempt;
      console.log(
        `  retry ${attempt} after ${wait}ms: ${err.message.slice(0, 80)}`,
      );
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function upload(objectPath, buf, type) {
  const res = await fetch(
    `${SUPA}/storage/v1/object/project-assets/${objectPath}`,
    {
      method: "POST",
      headers: {
        apikey: KEY,
        Authorization: AUTH,
        "Content-Type": type,
        "x-upsert": "true",
      },
      body: buf,
      signal: AbortSignal.timeout(120000),
    },
  );
  if (!res.ok)
    throw new Error(
      `upload ${res.status}: ${(await res.text()).slice(0, 150)}`,
    );
  return `${SUPA}/storage/v1/object/public/project-assets/${objectPath}`;
}

const existing = await rest(
  `home_discovery_cases?select=id,cover_image_url&category_key=eq.${category}`,
);
const have = new Map(existing.map((r) => [r.id, r.cover_image_url]));
console.log(
  `[${category}] content=${items.length} existing=${existing.length}`,
);

let made = 0;
let skipped = 0;
const LIMIT = Number(process.env.LIMIT || 0) || items.length;
const START = Number(process.env.START || 1);
for (let i = START - 1; i < Math.min(items.length, START - 1 + LIMIT); i++) {
  const id = `${category}-${String(i + 1).padStart(2, "0")}`;
  const item = items[i];
  if (have.get(id)) {
    skipped++;
    continue;
  }
  const t0 = Date.now();
  try {
    const { buf, type } = await genImage(item.prompt + STYLE);
    const url = await upload(
      `discovery-covers/${category}-${id}.png`,
      buf,
      type,
    );
    const row = {
      id,
      category_key: category,
      title: item.title,
      cover_image_url: url,
      author_name: "Look 精选",
      author_avatar_url: "/logo.svg",
      view_count: 600 + ((i * 137) % 1400),
      like_count: 30 + ((i * 53) % 150),
      case_url: "",
      seed_prompt: item.prompt,
      sort_order: i + 1,
      is_active: true,
    };
    await rest("home_discovery_cases?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([row]),
    });
    made++;
    const line = JSON.stringify({
      id,
      ms: Date.now() - t0,
      bytes: buf.length,
      at: new Date().toISOString(),
    });
    appendFileSync(progress, `${line}\n`);
    console.log(
      `ok ${id} ${Date.now() - t0}ms (${made} made, ${skipped} skipped)`,
    );
  } catch (err) {
    appendFileSync(
      progress,
      `${JSON.stringify({ id, error: String(err.message).slice(0, 200) })}\n`,
    );
    console.log(`FAIL ${id}: ${String(err.message).slice(0, 160)}`);
  }
  await new Promise((r) => setTimeout(r, Number(process.env.GAP_MS || 5000)));
}
console.log(`[${category}] done made=${made} skipped=${skipped}`);
