import { describe, expect, it } from "vitest";

import { adaptDeepAgentStream } from "./stream-adapter.js";

async function* events(list: unknown[]): AsyncGenerator<unknown> {
  for (const item of list) yield item;
}

async function collect(list: unknown[]) {
  const out: {
    type?: string;
    toolName?: string;
    input?: unknown;
    artifacts?: Array<Record<string, unknown>>;
  }[] = [];
  for await (const event of adaptDeepAgentStream({
    conversationId: "conv-1",
    runId: "run-1",
    sessionId: "session-1",
    stream: events(list),
  })) {
    out.push(event as never);
  }
  return out;
}

const QUESTIONS = [
  { question: "这张海报用来宣传什么？", options: ["新品发布", "门店开业"] },
  { question: "投放在哪？", options: ["朋友圈", "电梯屏"] },
];

describe("adaptDeepAgentStream tool input", () => {
  it("unwraps LangChain's {input: '<json>'} envelope", async () => {
    const out = await collect([
      {
        event: "on_tool_start",
        name: "ask_user_questions",
        run_id: "tool-1",
        data: { input: JSON.stringify({ questions: QUESTIONS }) },
      },
    ]);

    const started = out.find((e) => e.type === "tool.started");
    expect(started?.toolName).toBe("ask_user_questions");
    // The regression: this used to be { input: "<json string>" } and the UI read
    // input.questions as undefined, so the card never rendered.
    expect(started?.input).toEqual({ questions: QUESTIONS });
  });

  it("accepts args/payload envelopes and already-flat arguments", async () => {
    const out = await collect([
      {
        event: "on_tool_start",
        name: "generate_image",
        run_id: "t1",
        data: { args: { prompt: "coffee" } },
      },
      {
        event: "on_tool_start",
        name: "generate_image",
        run_id: "t2",
        data: { input: { prompt: "tea" } },
      },
      {
        event: "on_tool_start",
        name: "generate_image",
        run_id: "t3",
        data: { input: "not json" },
      },
    ]);

    const started = out.filter((e) => e.type === "tool.started");
    expect(started[0]?.input).toEqual({ prompt: "coffee" });
    expect(started[1]?.input).toEqual({ prompt: "tea" });
    // A non-JSON string is not a valid argument object — emit the event without input.
    expect(started[2]?.toolName).toBe("generate_image");
    expect(started[2]?.input).toBeUndefined();
  });
});

describe("adaptDeepAgentStream image lineage", () => {
  it("keeps prompt and parent IDs on extracted image artifacts", async () => {
    const out = await collect([
      {
        event: "on_tool_end",
        name: "generate_image",
        run_id: "t-image",
        data: {
          output: JSON.stringify({
            imageUrl: "https://example.com/result.png",
            mimeType: "image/png",
            width: 100,
            height: 80,
            model: "model/a",
            runId: "source-run",
            sessionId: "source-session",
            prompt: "make a variation",
            parentElementIds: ["parent-1"],
            createdAt: "2026-10-30T00:00:00.000Z",
          }),
        },
      },
    ]);

    const artifact = out.find((event) => event.type === "tool.completed")
      ?.artifacts?.[0];
    expect(artifact).toMatchObject({
      runId: "run-1",
      sessionId: "session-1",
      model: "model/a",
      prompt: "make a variation",
      parentElementIds: ["parent-1"],
      createdAt: "2026-10-30T00:00:00.000Z",
    });
  });
});
