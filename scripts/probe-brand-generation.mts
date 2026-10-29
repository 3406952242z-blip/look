/**
 * One real generation through the new default model, with brand constraints applied and
 * the colour audit run on the result. This is the quality claim, measured: how long a
 * brand-constrained image takes, and whether the colours land near the kit.
 */
import { readFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";

import {
  brandPromptSuffix,
  checkBrandColors,
  fetchImageBytes,
  loadBrandKitConstraints,
} from "../apps/server/src/features/brand-kit/brand-enforcement.js";
import { generateImage } from "../apps/server/src/generation/image-generation.js";

loadDotenv({ path: new URL("../.env.local", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1") });
// register-all reads provider keys at import time, so it must load after the env does.
const { loadServerEnv } = await import("../apps/server/src/config/env.js");
const { registerAllProviders } = await import(
  "../apps/server/src/generation/providers/register-all.js"
);
registerAllProviders(loadServerEnv());
const { resolveImageProviderName } = await import(
  "../apps/server/src/generation/providers/registry.js"
);

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => [m[1], m[2]!.replace(/^["']|["']$/g, "")]),
);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const admin = { apikey: key, authorization: `Bearer ${key}` };

const client = {
  from(table: string) {
    const build = (path: string) => ({
      select: () => build(path),
      eq: (column: string, value: string) => build(`${path}&${column}=eq.${value}`),
      order: () => build(path),
      limit: () => build(path),
      maybeSingle: async () => {
        const rows = await fetch(`${url}/rest/v1/${path}`, { headers: admin }).then((r) => r.json());
        return { data: Array.isArray(rows) ? (rows[0] ?? null) : rows };
      },
      then: (resolve: (value: unknown) => unknown) =>
        fetch(`${url}/rest/v1/${path}`, { headers: admin })
          .then((r) => r.json())
          .then((data) => resolve({ data })),
    });
    return build(`${table}?select=*`);
  },
  storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
};

const kits = (await fetch(`${url}/rest/v1/brand_kits?select=id,name&limit=1`, {
  headers: admin,
}).then((r) => r.json())) as { id: string; name: string }[];
const constraints = await loadBrandKitConstraints(client as never, kits[0]!.id);
if (!constraints) throw new Error("no kit");

const model = "openai-official/gemini-3.1-flash-image";
const prompt = `极简品牌海报：中央一枚单线描的咖啡豆，下方一行双语标题，大量留白。\n\n${brandPromptSuffix(constraints)}`;

console.log("model:", model, "| kit:", constraints.kitName);
const started = Date.now();
const result = await generateImage(resolveImageProviderName(model), {
  model,
  prompt,
  aspectRatio: "1:1",
});
const elapsed = Date.now() - started;
console.log(`generated in ${elapsed}ms → ${result.url.slice(0, 80)}`);

const bytes = await fetchImageBytes(result.url);
if (!bytes) throw new Error("could not fetch image");
const check = await checkBrandColors(bytes, constraints.colors.map((c) => c.hex));
console.log("palette:", check.palette.map((p) => `${p.hex}(${p.share})`).join(", "));
console.log("closest:", check.closest.map((c) => `${c.image}→${c.kit} ΔE${c.deltaE}`).join(" | "));
console.log("offBrand:", check.offBrand, "|", check.note);
console.log("bytes:", bytes.length);