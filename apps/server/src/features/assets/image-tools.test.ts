import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  compositeBackground,
  removeNearWhiteBackground,
  upscaleImage,
} from "./image-tools.js";

async function fixture(): Promise<Buffer> {
  return sharp({
    create: {
      width: 8,
      height: 6,
      channels: 4,
      background: { r: 250, g: 250, b: 248, alpha: 1 },
    },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: 4,
            height: 4,
            channels: 4,
            background: { r: 30, g: 80, b: 180, alpha: 1 },
          },
        })
          .png()
          .toBuffer(),
        left: 2,
        top: 1,
      },
      {
        input: await sharp({
          create: {
            width: 1,
            height: 1,
            channels: 4,
            background: { r: 232, g: 232, b: 232, alpha: 1 },
          },
        })
          .png()
          .toBuffer(),
        left: 1,
        top: 2,
      },
    ])
    .png()
    .toBuffer();
}

describe("asset image tools", () => {
  it("upscales with exact 2x and 4x dimensions", async () => {
    const input = await fixture();
    const two = await upscaleImage(input, 2);
    const four = await upscaleImage(input, 4);
    expect(await sharp(two).metadata()).toMatchObject({
      width: 16,
      height: 12,
      format: "png",
    });
    expect(await sharp(four).metadata()).toMatchObject({
      width: 32,
      height: 24,
      format: "png",
    });
  });

  it("removes near-white pixels and feathers subject edges", async () => {
    const output = await removeNearWhiteBackground(await fixture(), {
      threshold: 238,
      feather: 14,
    });
    const { data, info } = await sharp(output)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number) =>
      data[(y * info.width + x) * 4 + 3];
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(4, 3)).toBe(255);
    expect(alphaAt(1, 2)).toBeGreaterThan(0);
    expect(alphaAt(1, 2)).toBeLessThan(255);
  });

  it("composites a transparent subject onto solid and gradient backgrounds", async () => {
    const cutout = await removeNearWhiteBackground(await fixture(), {
      threshold: 238,
      feather: 14,
    });
    const solid = await compositeBackground(cutout, {
      type: "solid",
      color: "#ffcc00",
    });
    const gradient = await compositeBackground(cutout, {
      type: "gradient",
      startColor: "#13233f",
      endColor: "#ea6f45",
      angle: 45,
    });
    for (const output of [solid, gradient]) {
      const meta = await sharp(output).metadata();
      expect(meta).toMatchObject({
        width: 8,
        height: 6,
        format: "png",
        hasAlpha: true,
      });
      const stats = await sharp(output).stats();
      expect(stats.channels[3]?.min).toBe(255);
    }
  });
});
