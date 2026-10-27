// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ToolBlock } from "@loomic/shared";

import { ToolBlockView } from "../src/components/chat/tool-block-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

afterEach(() => {
  cleanup();
});

function makeBlock(overrides: Partial<ToolBlock>): ToolBlock {
  return {
    type: "tool",
    toolCallId: "call_1",
    toolName: "generate_image",
    status: "completed",
    input: { model: "openai-official/gpt-image-2", prompt: "test" },
    output: {},
    ...overrides,
  } as ToolBlock;
}

describe("ToolBlockView status line", () => {
  it("hides the tool status line for a completed image generation (card only)", () => {
    render(
      <ToolBlockView
        block={makeBlock({
          artifacts: [
            {
              type: "image",
              url: "https://example.com/x.png",
              title: "测试图",
              mimeType: "image/png",
              width: 1024,
              height: 1024,
            },
          ],
          outputSummary: "生成图片",
        })}
      />,
    );

    // No tool-call status row above the image card …
    expect(screen.queryByTestId("tool-status-line")).toBeNull();
    // … but the image card itself renders.
    expect(screen.getByAltText("测试图")).toBeInTheDocument();
  });

  it("hides the tool status line while an image generation is running (shimmer only)", () => {
    render(<ToolBlockView block={makeBlock({ status: "running" })} />);
    expect(screen.queryByTestId("tool-status-line")).toBeNull();
  });

  it("still shows the status line for non-image tools", () => {
    render(
      <ToolBlockView
        block={makeBlock({
          toolName: "read_local_folder",
          input: { path: "D:/aaaaaa" },
        })}
      />,
    );
    expect(screen.getByTestId("tool-status-line")).toBeInTheDocument();
  });
});
