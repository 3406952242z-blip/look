import sharp from "sharp";

/**
 * Brand enforcement for generated images.
 *
 * Two halves, both deterministic:
 *  1. constraints — the kit's colours, fonts and logos become part of the prompt and
 *     the reference images, so consistency does not depend on the model remembering to
 *     ask for the kit.
 *  2. verification — the result's dominant colours are compared against the kit in
 *     Lab space. A model that ignores "use #1B4332" now produces a checkable number
 *     instead of a silent style drift.
 */

export type BrandKitColor = {
  name: string | null;
  hex: string;
  role: string | null;
};

export type BrandKitConstraints = {
  kitId: string;
  kitName: string;
  colors: BrandKitColor[];
  fonts: { family: string; weight: string; role: string | null }[];
  logoUrls: string[];
  guidance: string;
};

type Row = Record<string, unknown>;

const HEX = /^#?([0-9a-f]{6})$/i;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = HEX.exec(value.trim());
  return match && match[1] ? `#${match[1].toUpperCase()}` : null;
}

/** Loads a kit and resolves logo asset URLs to something the image API can fetch. */
export async function loadBrandKitConstraints(
  client: {
    from: (table: string) => any;
    storage: { from: (bucket: string) => any };
  },
  kitId: string,
): Promise<BrandKitConstraints | null> {
  const { data: kit } = await client
    .from("brand_kits")
    .select("id, name, guidance_text")
    .eq("id", kitId)
    .maybeSingle();
  if (!kit) return null;

  const { data: assets } = await client
    .from("brand_kit_assets")
    .select("asset_type, display_name, role, text_content, file_url")
    .eq("kit_id", kitId)
    .order("sort_order", { ascending: true });

  const rows = (assets ?? []) as Row[];

  const colors: BrandKitColor[] = rows
    .filter((r) => r.asset_type === "color")
    .map((r) => ({
      name: (r.display_name as string | null) ?? null,
      hex: normalizeHex(r.text_content) ?? "",
      role: (r.role as string | null) ?? null,
    }))
    .filter((c) => c.hex.length === 7);

  const fonts = rows
    .filter((r) => r.asset_type === "font")
    .map((r) => ({
      family: String(r.text_content ?? ""),
      weight: String(
        (r as { metadata?: { weight?: string } }).metadata?.weight ?? "400",
      ),
      role: (r.role as string | null) ?? null,
    }))
    .filter((f) => f.family.length > 0);

  const logoPaths = rows
    .filter((r) => r.asset_type === "logo" && typeof r.file_url === "string")
    .map((r) => String(r.file_url));

  let logoUrls: string[] = [];
  if (logoPaths.length > 0) {
    const { data: signed } = await client.storage
      .from("brand-kit-assets")
      .createSignedUrls(logoPaths, 3600);
    logoUrls = ((signed ?? []) as { signedUrl?: string }[])
      .map((entry) => entry.signedUrl ?? "")
      .filter((url) => url.length > 0);
  }

  return {
    kitId: String(kit.id),
    kitName: String(kit.name ?? "Brand kit"),
    colors,
    fonts,
    logoUrls,
    guidance: String((kit as { guidance_text?: string }).guidance_text ?? ""),
  };
}

/** The instruction block appended to every generation prompt that has a kit. */
export function brandPromptSuffix(constraints: BrandKitConstraints): string {
  const lines: string[] = [`品牌规范（${constraints.kitName}）——必须遵守：`];
  if (constraints.colors.length > 0) {
    lines.push(
      `- 配色只能来自这组颜色：${constraints.colors
        .map((c) => `${c.hex}${c.name ? `（${c.name}）` : ""}`)
        .join("、")}。不要引入组外颜色。`,
    );
  }
  if (constraints.fonts.length > 0) {
    lines.push(
      `- 字体风格：${constraints.fonts
        .map(
          (f) =>
            `${f.family}${f.weight && f.weight !== "400" ? ` ${f.weight}` : ""}`,
        )
        .join("、")}。字形要接近，不要换成其他风格的字体。`,
    );
  }
  if (constraints.logoUrls.length > 0) {
    lines.push(
      "- 品牌标志保持原样：形状、比例和内部文字都不要重绘、不要变形、不要加效果。",
    );
  }
  if (constraints.guidance.trim().length > 0) {
    lines.push(`- 其他要求：${constraints.guidance.trim()}`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------- colour checking

function srgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function hexToLab(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return srgbToLab(
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  );
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number) => v.toString(16).padStart(2, "0").toUpperCase();
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** CIE76 distance — good enough to answer "is this colour off-brand". */
export function deltaE76(a: string, b: string): number {
  const [l1, a1, b1] = hexToLab(a);
  const [l2, a2, b2] = hexToLab(b);
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}

export type BrandColorCheck = {
  checked: boolean;
  palette: { hex: string; share: number }[];
  closest: { image: string; kit: string; deltaE: number }[];
  offBrand: boolean;
  note: string;
};

/** Dominant colours of the rendered image, quantised into a coarse 32-step grid. */
export async function dominantColors(
  bytes: Buffer,
  limit = 6,
): Promise<{ hex: string; share: number }[]> {
  const { data, info } = await sharp(bytes)
    .resize(96, 96, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buckets = new Map<
    string,
    { count: number; r: number; g: number; b: number }
  >();
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    // 32-step grid per channel: distinct brand colours usually survive, noise collapses.
    const key = `${Math.round(r / 32)},${Math.round(g / 32)},${Math.round(b / 32)}`;
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }

  const total = Math.max(1, info.width * info.height);
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((bucket) => ({
      hex: rgbToHex(
        Math.round(bucket.r / bucket.count),
        Math.round(bucket.g / bucket.count),
        Math.round(bucket.b / bucket.count),
      ),
      share: Number((bucket.count / total).toFixed(3)),
    }));
}

/**
 * Compares the image against the kit. `threshold` is the CIE76 distance above which a
 * dominant colour counts as off-brand (≈12 is roughly "visibly different").
 */
export async function checkBrandColors(
  bytes: Buffer,
  kitColors: string[],
  threshold = 12,
): Promise<BrandColorCheck> {
  const kit = kitColors
    .map(normalizeHex)
    .filter((hex): hex is string => hex !== null);
  if (kit.length === 0) {
    return {
      checked: false,
      palette: [],
      closest: [],
      offBrand: false,
      note: "品牌套件没有颜色，跳过校验。",
    };
  }

  const palette = await dominantColors(bytes, 6);
  // Baseline/greys are structural (paper, shadows); only judge the chromatic ones.
  const chromatic = palette.filter((entry) => {
    const [l, a, b] = hexToLab(entry.hex);
    const chroma = Math.sqrt(a * a + b * b);
    return !(chroma < 8 || l > 96); // skip near-grey and near-paper
  });

  const closest = (chromatic.length > 0 ? chromatic : palette).map((entry) => {
    let best = { kit: kit[0]!, deltaE: Number.POSITIVE_INFINITY };
    for (const candidate of kit) {
      const distance = deltaE76(entry.hex, candidate);
      if (distance < best.deltaE) best = { kit: candidate, deltaE: distance };
    }
    return {
      image: entry.hex,
      kit: best.kit,
      deltaE: Number(best.deltaE.toFixed(1)),
    };
  });

  const worst = closest.reduce(
    (acc, entry) => Math.min(acc, entry.deltaE),
    Number.POSITIVE_INFINITY,
  );
  const offBrand =
    chromatic.length > 0 && closest.every((entry) => entry.deltaE > threshold);
  const note = offBrand
    ? `画面主色与品牌色都不接近（最近的一对也差 ${Number.isFinite(worst) ? worst : "?"}）。`
    : `主色与品牌色的最近距离 ${Number.isFinite(worst) ? worst : "?"}，在容差内。`;

  return { checked: true, palette, closest, offBrand, note };
}

/** Fetches whatever the provider returned (http URL or data URL) into bytes. */
export async function fetchImageBytes(url: string): Promise<Buffer | null> {
  try {
    if (url.startsWith("data:")) {
      const base64 = url.slice(url.indexOf(",") + 1);
      return Buffer.from(base64, "base64");
    }
    const response = await fetch(url);
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}
