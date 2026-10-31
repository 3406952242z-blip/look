import sharp from "sharp";

export type RemoveBackgroundOptions = {
  /** Pixels whose darkest RGB channel is at least this value become transparent. */
  threshold?: number;
  /** Width of the near-white transition band (0-64). */
  feather?: number;
};

export type BackgroundOptions =
  | { type: "solid"; color: string }
  | {
      type: "gradient";
      startColor: string;
      endColor: string;
      angle?: number;
    };

export async function upscaleImage(
  input: Buffer,
  scale: 2 | 4,
): Promise<Buffer> {
  const metadata = await sharp(input).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Image dimensions could not be read.");
  }
  return sharp(input)
    .resize(metadata.width * scale, metadata.height * scale, {
      kernel: sharp.kernel.lanczos3,
      fit: "fill",
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export async function removeNearWhiteBackground(
  input: Buffer,
  options: RemoveBackgroundOptions = {},
): Promise<Buffer> {
  const threshold = Math.max(160, Math.min(255, options.threshold ?? 238));
  const feather = Math.max(0, Math.min(64, options.feather ?? 18));
  const image = sharp(input).ensureAlpha();
  const { data, info } = await image
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mask = Buffer.alloc(info.width * info.height);
  const low = threshold - feather;

  for (let pixel = 0; pixel < info.width * info.height; pixel += 1) {
    const offset = pixel * 4;
    const originalAlpha = data[offset + 3] ?? 255;
    const minChannel = Math.min(
      data[offset] ?? 0,
      data[offset + 1] ?? 0,
      data[offset + 2] ?? 0,
    );
    let colorAlpha = 255;
    if (minChannel >= threshold) colorAlpha = 0;
    else if (feather > 0 && minChannel > low) {
      const t = (threshold - minChannel) / feather;
      colorAlpha = Math.round(255 * t * t * (3 - 2 * t));
    }
    mask[pixel] = Math.round((originalAlpha * colorAlpha) / 255);
  }

  // The threshold band above is the feather: unlike a hard flood-fill, it
  // preserves partially transparent pixels around near-white edges without
  // accidentally eroding solid subject interiors.
  for (let pixel = 0; pixel < info.width * info.height; pixel += 1) {
    data[pixel * 4 + 3] = mask[pixel] ?? 0;
  }

  return sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export async function compositeBackground(
  input: Buffer,
  options: BackgroundOptions,
): Promise<Buffer> {
  const metadata = await sharp(input).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Image dimensions could not be read.");
  }

  let background: Buffer;
  if (options.type === "solid") {
    background = await sharp({
      create: {
        width: metadata.width,
        height: metadata.height,
        channels: 4,
        background: options.color,
      },
    })
      .png()
      .toBuffer();
  } else {
    const angle = Number.isFinite(options.angle) ? (options.angle ?? 135) : 135;
    const radians = (angle * Math.PI) / 180;
    const x = 50 + Math.cos(radians) * 50;
    const y = 50 + Math.sin(radians) * 50;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${metadata.width}" height="${metadata.height}"><defs><linearGradient id="g" x1="${100 - x}%" y1="${100 - y}%" x2="${x}%" y2="${y}%"><stop stop-color="${escapeSvg(options.startColor)}"/><stop offset="1" stop-color="${escapeSvg(options.endColor)}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    background = Buffer.from(svg);
  }

  return sharp(background)
    .composite([{ input, gravity: "centre" }])
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function escapeSvg(value: string): string {
  if (!/^#[0-9a-f]{3,8}$/iu.test(value)) {
    throw new Error("Background colors must be hexadecimal CSS colors.");
  }
  return value;
}
