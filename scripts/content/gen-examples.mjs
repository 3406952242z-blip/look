// Rewrite home_example_examples rows to the bilingual branding standard and
// attach a freshly generated preview image. Resumable: rows already pointing at
// our own generated asset are skipped.
// Usage: node --env-file=D:/aaaaaaaaa/ALOOK/.env.local gen-examples.mjs content-examples.json
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const QWEN_KEY = process.env.QWEN_IMAGE_API_KEY;
const MODEL = process.env.IMG_MODEL || "qwen-image-2.1-pro";
const ENDPOINT =
  process.env.QWEN_IMAGE_BASE_URL?.trim() ||
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const AUTH = ["Bearer", KEY].join(" ");
const STATE_DIR =
  process.env.STATE_DIR ||
  new URL("./state/", import.meta.url).pathname.replace(/^\//, "");
if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });

const items = JSON.parse(readFileSync(process.argv[2], "utf8"));
const progress = `${STATE_DIR}/examples.jsonl`;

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
  if (!res.ok) throw new Error(`REST ${res.status}: ${t.slice(0, 200)}`);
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
          model: MODEL,
          input: { messages: [{ role: "user", content: [{ text: prompt }] }] },
          parameters: { size: "1024*1024", n: 1 },
        }),
        signal: AbortSignal.timeout(180000),
      });
      const text = await res.text();
      if (res.status === 429 || res.status >= 500)
        throw new Error(`retryable ${res.status}: ${text.slice(0, 100)}`);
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
      await new Promise((r) => setTimeout(r, 8000 * attempt));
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

// Which rows already carry a generated preview of ours.
const existing = await rest(
  `home_example_examples?select=id,image_urls&id=in.(${items.map((i) => i.id).join(",")})`,
);
const done = new Set(
  existing
    .filter((r) =>
      (r.image_urls || []).some((u) => String(u).includes("home-examples/")),
    )
    .map((r) => r.id),
);
console.log(`examples: ${items.length}, already generated: ${done.size}`);

let made = 0;
for (const item of items) {
  if (done.has(item.id)) continue;
  const t0 = Date.now();
  try {
    const { buf, type } = await genImage(item.prompt);
    const url = await upload(
      `home-examples/${item.cat}-${item.id}.png`,
      buf,
      type,
    );
    const mentions = {
      mentions: [],
      title_en: item.title_en,
      prompt_zh: item.prompt_zh,
      ...(item.guide ? { guide: item.guide } : {}),
    };
    await rest(`home_example_examples?id=eq.${item.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        title: item.title,
        prompt: item.prompt,
        image_urls: [url],
        input_mentions: mentions,
      }),
    });
    made++;
    appendFileSync(
      progress,
      `${JSON.stringify({
        id: item.id,
        cat: item.cat,
        ms: Date.now() - t0,
        at: new Date().toISOString(),
      })}\n`,
    );
    console.log(`ok ${item.cat}/${item.id.slice(0, 8)} ${Date.now() - t0}ms`);
  } catch (err) {
    appendFileSync(
      progress,
      `${JSON.stringify({
        id: item.id,
        error: String(err.message).slice(0, 200),
      })}\n`,
    );
    console.log(
      `FAIL ${item.cat}/${item.id.slice(0, 8)}: ${String(err.message).slice(0, 140)}`,
    );
  }
  await new Promise((r) => setTimeout(r, Number(process.env.GAP_MS || 5000)));
}
console.log(`examples done, made=${made}`);
