import { describe, expect, it } from "vitest";

import { reapStaleRuns } from "./stale-run-reaper.js";

/** 够用的假 Supabase：记录 update 调用并回一行，用来验窗口判定和写入内容 */
function fakeClient(rowsFor: (status: string) => { id: string }[]) {
  const updates: {
    status: string;
    payload: Record<string, unknown>;
    before: string;
  }[] = [];
  let currentStatus = "";
  let currentBefore = "";
  const builder = {
    update(payload: Record<string, unknown>) {
      return {
        eq(_col: string, value: string) {
          currentStatus = value;
          currentBefore = "";
          return {
            lt(_col2: string, before: string) {
              currentBefore = before;
              return {
                select: async () => {
                  updates.push({
                    status: currentStatus,
                    payload,
                    before: currentBefore,
                  });
                  return { data: rowsFor(currentStatus), error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  return { client: { from: () => builder } as never, updates };
}

describe("reapStaleRuns", () => {
  it("用保守窗口收掉僵尸 run，并写明确的原因", async () => {
    const { client, updates } = fakeClient((status) =>
      status === "accepted" ? [{ id: "a" }, { id: "b" }] : [{ id: "c" }],
    );

    const result = await reapStaleRuns({
      getAdminClient: () => client,
      now: () => new Date("2026-10-30T12:00:00Z"),
    });

    expect(result).toEqual({ accepted: 2, running: 1 });

    // accepted 窗口 5 分钟，running 窗口 20 分钟
    expect(updates[0]?.before).toBe("2026-10-30T11:55:00.000Z");
    expect(updates[1]?.before).toBe("2026-10-30T11:40:00.000Z");

    expect(updates[0]?.payload).toMatchObject({
      status: "failed",
      error_code: "run_never_started",
    });
    expect(updates[1]?.payload).toMatchObject({
      status: "failed",
      error_code: "run_abandoned",
    });
  });

  it("没有僵尸时不动任何行", async () => {
    const { client, updates } = fakeClient(() => []);
    const result = await reapStaleRuns({ getAdminClient: () => client });
    expect(result).toEqual({ accepted: 0, running: 0 });
    expect(updates).toHaveLength(2);
  });
});
