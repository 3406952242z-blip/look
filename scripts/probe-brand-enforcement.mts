/**
 * Verifies brand enforcement without spending a generation:
 *  1. loads a real brand kit and prints the prompt suffix the model will receive
 *  2. runs the colour audit against an image we already produced
 */
import { readFileSync } from "node:fs";

import sharp from "sharp";

import {
  checkBrandColors,
  loadBrandKitConstraints,
} from "../apps/server/src/features/brand-kit/brand-enforcement.js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const admin = { apikey: key, authorization: `Bearer ${key}` };

// A minimal client shaped like the supabase one the service expects.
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
  storage: {
    from() {
      return {
        createSignedUrls: async (paths: string[]) => {
          const response = await fetch(`${url}/storage/v1/object/sign/brand-kit-assets/${paths[0]}`, {
            method: "POST",
            headers: { ...admin, "content-type": "application/json" },
            body: JSON.stringify({ expiresIn: 3600 }),
          });
          if (!response.ok) return { data: [] };
          const body = (await response.json()) as { signedURL?: string };
          return { data: [{ signedUrl: `${url}/storage/v1${body.signedURL}`, path: paths[0] }] };
        },
      };
    },
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const kits = await fetch(`${url}/rest/v1/brand_kits?select=id,name&limit=3`, { headers: admin }).then(
  (r) => r.json() as Promise<{ id: string; name: string }[]>,
);
console.log("kits:", kits.map((k) => `${k.name}(${k.id.slice(0, 8)})`).join(", "));

const constraints = await loadBrandKitConstraints(client as never, kits[0]!.id);
if (!constraints) throw new Error("kit not loaded");
console.log("colors:", constraints.colors.map((c) => c.hex).join(", "));
console.log("fonts:", constraints.fonts.map((f) => f.family).join(", "));
console.log("logos:", constraints.logoUrls.length);

const { brandPromptSuffix } = await import(
  "../apps/server/src/features/brand-kit/brand-enforcement.js"
);
console.log("\n--- prompt suffix ---\n" + brandPromptSuffix(constraints));

// Colour audit: an on-brand swatch must pass, a traffic-cone orange must fail.
const make = async (hex: string) =>
  sharp({
    create: { width: 64, height: 64, channels: 3, background: hex },
  })
    .png()
    .toBuffer();

const onBrand = await checkBrandColors(await make(constraints.colors[0]!.hex), constraints.colors.map((c) => c.hex));
console.log("\non-brand swatch →", JSON.stringify({ offBrand: onBrand.offBrand, note: onBrand.note }));
const offBrand = await checkBrandColors(await make("#FF3B00"), constraints.colors.map((c) => c.hex));
console.log("off-brand swatch →", JSON.stringify({ offBrand: offBrand.offBrand, note: offBrand.note }));