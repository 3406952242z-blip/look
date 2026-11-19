/**
 * 画布快照栈：撤销 / 重做 / 版本历史共用一份。
 *
 * 为什么自己写：Excalidraw 0.18 的 imperative API 只暴露 `history.clear`，
 * 没有 undo/redo 方法。它的内部撤销栈藏在键盘事件后面，外部拿不到，也读不出
 * "现在栈里有几步"。所以按钮、版本列表这些需要被看见的东西只能自己维护。
 *
 * 设计要点：
 * - 指纹用 `id:version`。Excalidraw 每改动一次元素就把 version +1，
 *   所以这个串比 JSON.stringify 快几个数量级，又比"数组长度相同"准。
 * - 纯函数 + 工厂，不碰 DOM，能单测。
 * - 栈有上限，超了丢最旧的（不丢"最初状态"，那是给用户回到起点用的）。
 */

export type CanvasElementLike = { id?: unknown; version?: unknown };

export type Snapshot = {
  /** 快照内容，直接喂回 updateScene({ elements }) */
  elements: readonly CanvasElementLike[];
  /** 入栈时间，ms */
  at: number;
  /** 人可读的名字，例如「手动保存」「自动」「撤销点」 */
  label: string;
  fingerprint: string;
};

export type HistoryOptions = {
  /** 最多留多少步，默认 50 */
  max?: number;
};

export function fingerprintOf(elements: readonly CanvasElementLike[]): string {
  // 顺序敏感：Excalidraw 的元素顺序会随 z-index 变化，顺序变了就是不同画面
  let out = "";
  for (const element of elements) {
    const id = typeof element?.id === "string" ? element.id : "";
    const version = typeof element?.version === "number" ? element.version : 0;
    out += `${id}:${version};`;
  }
  return out;
}

export function createHistory(options: HistoryOptions = {}) {
  const max = Math.max(2, options.max ?? 50);
  let stack: Snapshot[] = [];
  /** 指针指向"当前画面"所在的那一格；-1 表示还没有任何快照 */
  let cursor = -1;

  const clone = (elements: readonly CanvasElementLike[]): CanvasElementLike[] => [
    ...elements,
  ];

  const trim = () => {
    if (stack.length <= max) return;
    // 保留第 0 格（最初状态）和最近 max-1 格
    const first = stack[0];
    const rest = stack.slice(stack.length - (max - 1));
    stack = first ? [first, ...rest] : rest;
    cursor = stack.length - 1;
  };

  return {
    /**
     * 记一个快照。内容与当前指针那格一致时返回 false（不入栈），
     * 所以 canUndo 不会出现"点一下没反应"的空步。
     */
    push(elements: readonly CanvasElementLike[], label = "自动"): boolean {
      const fingerprint = fingerprintOf(elements);
      if (cursor >= 0 && stack[cursor]?.fingerprint === fingerprint) {
        return false;
      }
      // 在历史中间做了新动作：后面那些"重做"分支作废，和编辑器一致
      if (cursor < stack.length - 1) {
        stack = stack.slice(0, cursor + 1);
      }
      stack.push({ elements: clone(elements), at: Date.now(), label, fingerprint });
      cursor = stack.length - 1;
      trim();
      return true;
    },

    /** 回到上一格。已经在最旧一格时返回 null */
    undo(): Snapshot | null {
      if (cursor <= 0) return null;
      cursor -= 1;
      return stack[cursor] ?? null;
    },

    redo(): Snapshot | null {
      if (cursor >= stack.length - 1) return null;
      cursor += 1;
      return stack[cursor] ?? null;
    },

    /** 跳到任意一格（版本历史里点某一条） */
    goto(index: number): Snapshot | null {
      if (index < 0 || index >= stack.length) return null;
      cursor = index;
      return stack[index] ?? null;
    },

    get canUndo(): boolean {
      return cursor > 0;
    },

    get canRedo(): boolean {
      return cursor >= 0 && cursor < stack.length - 1;
    },

    get index(): number {
      return cursor;
    },

    get size(): number {
      return stack.length;
    },

    /** 从旧到新，给版本面板渲染 */
    list(): Snapshot[] {
      return stack.map((item) => ({ ...item, elements: clone(item.elements) }));
    },

    /** 清空（换画布时用） */
    reset(elements: readonly CanvasElementLike[] = []): void {
      stack = [];
      cursor = -1;
      if (elements.length > 0) {
        const fingerprint = fingerprintOf(elements);
        stack.push({
          elements: clone(elements),
          at: Date.now(),
          label: "打开时",
          fingerprint,
        });
        cursor = 0;
      }
    },
  };
}

export type CanvasHistory = ReturnType<typeof createHistory>;