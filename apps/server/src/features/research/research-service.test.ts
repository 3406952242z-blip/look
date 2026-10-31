import { describe, expect, it } from "vitest";

import {
  assertPublicDestination,
  normalizePublicUrl,
} from "./research-service.js";

describe("research URL safety", () => {
  it("accepts HTTPS public URLs and rejects HTTP/private hosts", async () => {
    expect(normalizePublicUrl("https://example.com/path")).toBe(
      "https://example.com/path",
    );
    expect(() => normalizePublicUrl("http://example.com")).toThrow(
      "Only public HTTPS URLs",
    );
    expect(() => normalizePublicUrl("https://127.0.0.1/internal")).toThrow(
      "Only public HTTPS URLs",
    );
    await expect(
      assertPublicDestination("https://127.0.0.1/internal"),
    ).rejects.toThrow();
  });
});
