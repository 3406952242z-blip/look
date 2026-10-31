/**
 * Top brand kits up to the standard each kit should carry:
 * 9 colours, 7 fonts, 4 logos (20 assets).
 *
 * Current kits have 6/5/3 and one has no logos at all. Colours and fonts are
 * appended from curated, licence-clean sources (OFL / Apache / MIT), and the
 * missing logos are generated as geometric SVG marks in the kit's own palette,
 * uploaded to the same `<userId>/<kitId>/<file>.svg` path the existing logos use.
 *
 * Idempotent: an asset is skipped when its display_name already exists.
 *
 * Usage: node scripts/topup-brand-kits.mjs [--dry]
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const DRY = process.argv.includes("--dry");

const TARGET = { color: 9, font: 7, logo: 4 };

// Licence-clean font shelf: OFL / Apache-2.0 only, with attribution.
const FONT_SHELF = [
  {
    name: "Inter · OFL",
    role: "role=ui",
    text: "Inter (SIL OFL 1.1) · https://github.com/rsms/inter",
  },
  {
    name: "Space Grotesk · OFL",
    role: "role=display",
    text: "Space Grotesk (SIL OFL 1.1) · https://github.com/floriankarsten/space-grotesk",
  },
  {
    name: "Noto Sans SC · OFL",
    role: "role=cjk",
    text: "Noto Sans SC (SIL OFL 1.1) · https://fonts.google.com/noto",
  },
  {
    name: "Newsreader · OFL",
    role: "role=editorial",
    text: "Newsreader (SIL OFL 1.1) · https://fonts.google.com/specimen/Newsreader",
  },
  {
    name: "JetBrains Mono · OFL",
    role: "role=mono",
    text: "JetBrains Mono (SIL OFL 1.1) · https://github.com/JetBrains/JetBrainsMono",
  },
  {
    name: "Fraunces · OFL",
    role: "role=accent",
    text: "Fraunces (SIL OFL 1.1) · https://github.com/undercasetype/Fraunces",
  },
  {
    name: "Instrument Serif · OFL",
    role: "role=serif",
    text: "Instrument Serif (SIL OFL 1.1) · https://fonts.google.com/specimen/Instrument+Serif",
  },
  {
    name: "Manrope · OFL",
    role: "role=body",
    text: "Manrope (SIL OFL 1.1) · https://github.com/sharanda/manrope",
  },
];

const COLOR_ROLES = [
  "主色 / 大面积背景",
  "辅助色 / 卡片底",
  "强调色 / CTA",
  "文字主色",
  "文字次色",
  "分隔线",
  "深色强调",
  "荧光点缀",
  "中性过渡",
];

const hexToRgb = (hex) => {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
};
const toHex = (rgb) =>
  `#${rgb
    .map((n) =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const shade = (hex, factor) => toHex(hexToRgb(hex).map((n) => n * factor));
const mix = (a, b, t) =>
  toHex(hexToRgb(a).map((n, i) => n + (hexToRgb(b)[i] - n) * t));

const get = async (path) => {
  const res = await fetch(`${SUPA}/rest/v1/${path}`, { headers: H });
  return res.json();
};

/** Four marks, all derived from the same geometry so a kit stays coherent. */
function logoSvgs(name, colors) {
  const [primary, secondary, accent] = colors;
  const initials = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 1)
    .map((w) => w[0].toUpperCase())
    .join("");

  const wrap = (inner) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${inner}</svg>`;

  return [
    {
      slug: "mark-circle",
      svg: wrap(
        `<circle cx="60" cy="60" r="46" fill="none" stroke="${primary}" stroke-width="10"/><path d="M38 74 L60 34 L82 74 Z" fill="${accent}"/>`,
      ),
    },
    {
      slug: "mark-monogram",
      svg: wrap(
        `<rect x="12" y="12" width="96" height="96" rx="26" fill="${primary}"/><text x="60" y="78" font-family="Inter, Helvetica, Arial, sans-serif" font-size="52" font-weight="700" fill="${secondary}" text-anchor="middle">${initials || "A"}</text>`,
      ),
    },
    {
      slug: "mark-badge",
      svg: wrap(
        `<circle cx="60" cy="60" r="44" fill="${secondary}"/><circle cx="60" cy="60" r="30" fill="none" stroke="${primary}" stroke-width="6"/><circle cx="60" cy="60" r="10" fill="${accent}"/>`,
      ),
    },
    {
      slug: "mark-stack",
      svg: wrap(
        `<rect x="22" y="22" width="76" height="20" rx="10" fill="${primary}"/><rect x="22" y="50" width="58" height="20" rx="10" fill="${accent}"/><rect x="22" y="78" width="40" height="20" rx="10" fill="${secondary}"/>`,
      ),
    },
  ];
}

const kits = await get("brand_kits?select=id,name,user_id");
if (!Array.isArray(kits)) {
  console.log("cannot read brand_kits");
  process.exit(1);
}

for (const kit of kits) {
  const assets = await get(
    `brand_kit_assets?select=id,asset_type,display_name,text_content,sort_order&kit_id=eq.${kit.id}`,
  );
  const rows = Array.isArray(assets) ? assets : [];
  const have = { color: [], font: [], logo: [] };
  for (const r of rows) have[r.asset_type]?.push(r);

  const palette = have.color
    .map((c) => c.text_content)
    .filter((c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c));
  const base = palette[0] ?? "#1F3A32";
  const accent = palette[palette.length - 1] ?? "#C9A227";
  const inserts = [];
  const pushRow = (o) =>
    inserts.push({
      kit_id: kit.id,
      asset_type: o.asset_type,
      display_name: o.display_name,
      role: o.role ?? null,
      sort_order: o.sort_order,
      text_content: o.text_content ?? null,
      file_url: o.file_url ?? null,
      metadata: o.metadata ?? {},
    });

  // colours: derive tints/shades from the kit's own palette instead of inventing hues
  const derived = [
    shade(base, 1.35),
    mix(base, "#000000", 0.45),
    mix(accent, "#FFFFFF", 0.55),
    mix(base, accent, 0.4),
    shade(base, 0.7),
    mix(base, "#FFFFFF", 0.86),
  ];
  const existingHex = new Set(palette.map((p) => p.toLowerCase()));
  let ci = have.color.length;
  for (const hex of derived) {
    if (ci >= TARGET.color) break;
    if (existingHex.has(hex.toLowerCase())) continue;
    existingHex.add(hex.toLowerCase());
    pushRow({
      asset_type: "color",
      display_name: `衍生色 ${ci + 1} · ${hex.toUpperCase()}`,
      role: COLOR_ROLES[ci % COLOR_ROLES.length],
      sort_order: ci,
      text_content: hex.toUpperCase(),
      metadata: { derivedFrom: base, method: "tint/shade of kit palette" },
    });
    ci++;
  }

  // fonts: append from the licence-clean shelf
  const haveFontNames = new Set(
    have.font.map((f) => (f.display_name ?? "").toLowerCase()),
  );
  let fi = have.font.length;
  for (const font of FONT_SHELF) {
    if (fi >= TARGET.font) break;
    if (haveFontNames.has(font.name.toLowerCase())) continue;
    pushRow({
      asset_type: "font",
      display_name: font.name,
      role: font.role,
      sort_order: fi,
      text_content: font.text,
      metadata: {
        source: "open-source",
        license: "OFL/Apache-2.0",
        attribution: font.text.split(" · ")[1] ?? "",
      },
    });
    fi++;
  }

  // logos: generate and upload the missing marks
  const haveLogos = new Set(
    have.logo.map((l) => (l.display_name ?? "").toLowerCase()),
  );
  const marks = logoSvgs(kit.name ?? "Brand", [
    base,
    accent,
    mix(base, "#FFFFFF", 0.75),
  ]);
  let li = have.logo.length;
  for (const mark of marks) {
    if (li >= TARGET.logo) break;
    if (haveLogos.has(mark.slug)) continue;

    const objectPath = `${kit.user_id}/${kit.id}/topup-${mark.slug}.svg`;
    if (!DRY) {
      const up = await fetch(
        `${SUPA}/storage/v1/object/project-assets/${objectPath}`,
        {
          method: "POST",
          headers: {
            ...H,
            "content-type": "image/svg+xml",
            "x-upsert": "true",
          },
          body: Buffer.from(mark.svg, "utf8"),
        },
      );
      if (!up.ok) {
        console.log(`  upload failed ${up.status} ${objectPath}`);
        continue;
      }
    }
    pushRow({
      asset_type: "logo",
      display_name: mark.slug,
      sort_order: li,
      file_url: objectPath,
      metadata: {
        source: "generated",
        license: "project-owned",
        format: "svg",
        viewBox: "120x120",
      },
    });
    li++;
  }

  if (inserts.length && !DRY) {
    const res = await fetch(`${SUPA}/rest/v1/brand_kit_assets`, {
      method: "POST",
      headers: {
        ...H,
        "content-type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(inserts),
    });
    if (!res.ok)
      console.log(
        `  insert failed ${res.status} ${(await res.text()).slice(0, 140)}`,
      );
  }

  const after = {
    color:
      have.color.length +
      inserts.filter((i) => i.asset_type === "color").length,
    font:
      have.font.length + inserts.filter((i) => i.asset_type === "font").length,
    logo:
      have.logo.length + inserts.filter((i) => i.asset_type === "logo").length,
  };
  console.log(
    `${(kit.name ?? kit.id).slice(0, 24).padEnd(26)} +${String(inserts.length).padStart(2)} → color=${after.color} font=${after.font} logo=${after.logo}`,
  );
}
