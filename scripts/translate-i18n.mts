/**
 * 用项目自己的模型通道批量把 UI 中文翻成英文，写进 i18n-dict.ts 的 EN_DICT。
 *
 * 只补缺失词条，不动已有译文。输出必须能 JSON.parse，解析失败的批次重试一次。
 */
import { readFileSync, writeFileSync } from "node:fs";

const env: Record<string, string> = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const BASE = env.OPENAI_API_BASE?.replace(/\/+$/, "") ?? "";
const KEY = env.OPENAI_API_KEY ?? "";
const MODEL = process.argv[2] ?? env.I18N_TRANSLATE_MODEL ?? "qwen3.8-flash";

const allTargets: string[] = JSON.parse(
  readFileSync(new URL("./_i18n-new.json", import.meta.url), "utf8"),
);
// 支持分片跑：tsx scripts/translate-i18n.mts <model> [from] [to]
const from = Number(process.argv[3] ?? 0);
const to = Number(process.argv[4] ?? allTargets.length);
const targets = allTargets.slice(from, to);
console.log(`分片 ${from}..${to}（共 ${allTargets.length}）`);
if (!BASE || !KEY) throw new Error("缺少 OPENAI_API_BASE / OPENAI_API_KEY");

const SYSTEM = `You translate UI copy for a design tool. For each Chinese string, return natural,
concise English UI copy. Keep placeholders, punctuation intent, and casing style. Product names
(Details: Look, ComfyUI, Supabase, Figma) stay as-is. If a string is a technical diagnostic
(e.g. "#111：近黑"), translate it literally. Return ONLY a JSON object mapping each exact input
string to its English translation.`;

async function translate(batch: string[]): Promise<Record<string, string>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: JSON.stringify(batch) },
        ],
      }),
    });
    if (!res.ok) {
      console.log(`  接口 ${res.status}: ${(await res.text()).slice(0, 160)}`);
      continue;
    }
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = body.choices?.[0]?.message?.content ?? "";
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (!json) continue;
    try {
      const parsed = JSON.parse(json) as Record<string, string>;
      const clean: Record<string, string> = {};
      for (const [zh, en] of Object.entries(parsed)) {
        if (typeof en === "string" && en.trim() && /[\u4e00-\u9fa5]/.test(zh)) {
          // 译文里不该再有中文（专有名词除外，这里只做基本校验）
          clean[zh] = en.trim();
        }
      }
      if (Object.keys(clean).length > 0) return clean;
    } catch {
      /* 重试 */
    }
  }
  return {};
}

let result: Record<string, string> = {};
try {
  result = JSON.parse(readFileSync(new URL("./_i18n-en.json", import.meta.url), "utf8"));
} catch {
  result = {};
}
const BATCH = 40;
for (let i = 0; i < targets.length; i += BATCH) {
  const batch = targets.slice(i, i + BATCH);
  const done = await translate(batch);
  Object.assign(result, done);
  console.log(`  ${Math.min(i + BATCH, targets.length)}/${targets.length} 已译 ${Object.keys(result).length}`);
}
console.log(`共翻译 ${Object.keys(result).length}/${targets.length}`);
writeFileSync(new URL("./_i18n-en.json", import.meta.url), JSON.stringify(result, null, 1), "utf8");