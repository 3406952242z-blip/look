/**
 * stream 结束后，把还挂在 "running" 的工具块收尾。
 *
 * 为什么必须做：这条消息会被存进数据库，前端以后每次打开都会照着它渲染。
 * 工具卡停在 running 有两种来源，都不是前端的问题：
 *   1) run 超时/失败被中断，工具还没跑完就断了 —— 事件本来就到不了；
 *   2) 工具真正的完成靠后台作业（出图），完成信息走的是画布更新，不是 tool.completed ——
 *      run 完成时这个块仍然是 running。
 * 存进去之前不收拾，就等于把"当时没收到终态"这个临时状态固化成永久事实。
 */

export type ToolStatus = "running" | "completed" | "failed";

/** 只约束用得到的字段，别把调用方的联合类型卡死 */
type BlockLike = { type?: string; status?: unknown; artifacts?: unknown };

function asRecord(block: BlockLike): Record<string, unknown> {
  return block as unknown as Record<string, unknown>;
}

export type TerminalKind = "completed" | "failed" | "canceled" | "unknown";

/**
 * @param blocks    要持久化的内容块
 * @param terminal  这一轮的终态（来自最后一个终态事件，没收到就是 "unknown"）
 * @param now       时间戳函数，测试里固定用
 */
export function finalizeToolBlocks<T extends BlockLike>(
  blocks: T[],
  terminal: TerminalKind,
  now: () => string = () => new Date().toISOString(),
): T[] {
  return blocks.map((block): T => {
    if (block.type !== "tool" || block.status !== "running") return block;
    const record = asRecord(block);

    // 有产物就说明工具实际干完了，只是完成事件没走到这里
    const hasArtifacts =
      Array.isArray(record.artifacts) && record.artifacts.length > 0;
    if (hasArtifacts) {
      return {
        ...(block as object),
        status: "completed",
        finishedBy: "artifacts",
      } as unknown as T;
    }

    if (terminal === "completed") {
      // run 完成了，工具却不声不响 —— 结果走了别的通道（画布更新）。
      // 标完成是对的，但留下记号，方便以后统计"有多少工具靠自己回填"。
      return {
        ...(block as object),
        status: "completed",
        finishedBy: "run_completed",
      } as unknown as T;
    }

    const reason =
      terminal === "canceled"
        ? "已取消，这个工具没跑完"
        : "这一轮没跑完就结束了，这个工具的结果没回来";
    return {
      ...(block as object),
      status: "failed",
      errorSummary: reason,
      finishedAt: now(),
      finishedBy: terminal === "unknown" ? "stream_ended" : terminal,
    } as unknown as T;
  });
}

/** 从事件列表里取最后一个终态；没有就返回 unknown */
export function terminalKindOf(events: { type: string }[]): TerminalKind {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const type = events[i]?.type;
    if (type === "run.completed") return "completed";
    if (type === "run.failed") return "failed";
    if (type === "run.canceled") return "canceled";
  }
  return "unknown";
}
