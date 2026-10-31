import { describe, expect, it } from "vitest";

import { finalizeToolBlocks, terminalKindOf } from "./finalize-tool-blocks.js";

const tool = (over: Record<string, unknown> = {}) => ({
  type: "tool" as const,
  toolCallId: "t1",
  toolName: "generate_image",
  status: "running" as const,
  ...over,
});

describe("finalizeToolBlocks", () => {
  it("run 完成但工具没回话 → 标完成并记号（结果是走画布更新回来的）", () => {
    const block = (
      finalizeToolBlocks([tool()], "completed") as Record<string, unknown>[]
    )[0]!;
    expect(block.status).toBe("completed");
    expect(block.finishedBy).toBe("run_completed");
  });

  it("有产物就直接算完成，不管终态是什么", () => {
    const block = (
      finalizeToolBlocks(
        [tool({ artifacts: [{ url: "x.png" }] })],
        "failed",
      ) as Record<string, unknown>[]
    )[0]!;
    expect(block.status).toBe("completed");
    expect(block.finishedBy).toBe("artifacts");
  });

  it("超时/失败/取消 → 标失败并写清原因（不能留 running 骗人）", () => {
    const failed = (
      finalizeToolBlocks([tool()], "failed") as Record<string, unknown>[]
    )[0]!;
    expect(failed.status).toBe("failed");
    expect(String(failed.errorSummary)).toContain("没回来");

    const canceled = (
      finalizeToolBlocks([tool()], "canceled") as Record<string, unknown>[]
    )[0]!;
    expect(canceled.status).toBe("failed");
    expect(String(canceled.errorSummary)).toContain("取消");

    const unknown = (
      finalizeToolBlocks([tool()], "unknown") as Record<string, unknown>[]
    )[0]!;
    expect(unknown.status).toBe("failed");
    expect(unknown.finishedBy).toBe("stream_ended");
  });

  it("已经结束的块不动，纯文本块也不动", () => {
    const done = tool({ status: "completed" });
    const text = { type: "text", text: "hi" };
    const out = finalizeToolBlocks([done, text], "completed");
    expect(out[0]).toBe(done);
    expect(out[1]).toBe(text);
  });
});

describe("terminalKindOf", () => {
  it("取最后一个终态", () => {
    expect(
      terminalKindOf([
        { type: "run.started" },
        { type: "run.failed" },
        { type: "run.completed" },
      ]),
    ).toBe("completed");
    expect(
      terminalKindOf([{ type: "run.completed" }, { type: "run.failed" }]),
    ).toBe("failed");
    expect(terminalKindOf([{ type: "message.delta" }])).toBe("unknown");
  });
});
