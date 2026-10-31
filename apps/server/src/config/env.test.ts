import { describe, expect, it } from "vitest";

import { resolveDefaultAgentModel } from "./env.js";

describe("resolveDefaultAgentModel", () => {
  it("prefers an explicitly configured agent model", () => {
    // Regression: a deployment pointing LOOMIC_AGENT_MODEL at a relay
    // (dashscope:qwen3.8-max) still handed brand-new workspaces "gpt-4.1",
    // so every run for a fresh account failed with "AI 服务暂时不可用".
    expect(
      resolveDefaultAgentModel({
        agentModel: "dashscope:qwen3.8-max",
        openAIApiKey: "sk-test",
      }),
    ).toBe("dashscope:qwen3.8-max");
  });

  it("falls back to gemini when only Google is configured", () => {
    expect(resolveDefaultAgentModel({ googleApiKey: "google-key" })).toBe(
      "gemini-2.5-flash",
    );
  });

  it("ignores a blank configured model and uses the OpenAI default", () => {
    expect(
      resolveDefaultAgentModel({ agentModel: "   ", openAIApiKey: "sk-test" }),
    ).toBe("gpt-4.1");
  });
});
