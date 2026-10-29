import { describe, expect, it } from "vitest";
import { imageArtifactSchema } from "./artifacts.js";

describe("imageArtifactSchema", () => {
  it("accepts artifact with placement coordinates", () => {
    const result = imageArtifactSchema.parse({
      type: "image",
      url: "https://example.com/img.png",
      mimeType: "image/png",
      width: 512,
      height: 512,
      placement: { x: 100, y: 200, width: 512, height: 512 },
    });
    expect(result.placement).toEqual({
      x: 100,
      y: 200,
      width: 512,
      height: 512,
    });
  });

  it("accepts lineage metadata for generated images", () => {
    const result = imageArtifactSchema.parse({
      type: "image",
      url: "https://example.com/variation.png",
      mimeType: "image/png",
      width: 1024,
      height: 1024,
      model: "model/a",
      prompt: "make a variation",
      runId: "run-1",
      sessionId: "session-1",
      parentElementIds: ["parent-1"],
      createdAt: "2026-10-30T00:00:00.000Z",
    });

    expect(result.parentElementIds).toEqual(["parent-1"]);
    expect(result.prompt).toBe("make a variation");
  });

  it("succeeds without placement (backward compat)", () => {
    const result = imageArtifactSchema.parse({
      type: "image",
      url: "https://example.com/img.png",
      mimeType: "image/png",
      width: 512,
      height: 512,
    });
    expect(result.placement).toBeUndefined();
  });
});
