/**
 * 画布自动备份的判定逻辑。
 *
 * 背景：`canvas_versions` 表一直是 0 行 —— 它只在用户手动点「发布版本」时写入，
 * 而那个入口在分享面板里，面向的是"发给甲方"。用户自己画了三小时、误删一个图层、
 * 关掉浏览器，就没有任何地方能找回来。
 *
 * 所以补一条本地自动备份：步数到位或时间到位就静默存一版。
 *
 * 阈值取值的理由：
 * - 至少 5 步才存第一版：刚打开画布动两下就存，会堆一堆没意义的"空白版本"，
 *   真正想找的时候反而翻不到。
 * - 20 步：一次像样的改版大约这个量级，再密就是拿库当磁盘写。
 * - 5 分钟：兜底那些"步数少但时间久"的会话（长时间微调一张图的构图）。
 *
 * 纯函数，不碰网络也不碰时间，方便单测。
 */

export type AutobackupState = {
  /** 自上次备份以来入栈的步数 */
  steps: number;
  /** 上次备份的时间戳，0 表示还没备份过 */
  lastAt: number;
};

export type AutobackupOptions = {
  /** 攒够多少步就存，默认 20 */
  minSteps?: number;
  /** 最长多久存一次（ms），默认 5 分钟 */
  maxIntervalMs?: number;
  /** 第一版之前至少要有这么多步，避免空白版本，默认 5 */
  floorSteps?: number;
};

export const createAutobackupState = (): AutobackupState => ({ steps: 0, lastAt: 0 });

export function shouldBackup(
  state: AutobackupState,
  now: number,
  options: AutobackupOptions = {},
): boolean {
  const minSteps = options.minSteps ?? 20;
  const maxIntervalMs = options.maxIntervalMs ?? 5 * 60 * 1000;
  const floorSteps = options.floorSteps ?? 5;

  // 从没备份过：先攒够 floorSteps，否则一打开画布就存一个空版本
  if (state.lastAt === 0) return state.steps >= floorSteps;

  if (state.steps >= minSteps) return true;
  // 时间到了但一步没走 —— 内容没变，存它没意义
  if (state.steps === 0) return false;
  return now - state.lastAt >= maxIntervalMs;
}

/** 备份成功后调用，重置计数 */
export function markBackedUp(state: AutobackupState, now: number): AutobackupState {
  return { steps: 0, lastAt: now };
}

/** 备份的版本名：让用户在版本列表里一眼认出这是自动存的还是自己发布的 */
export function autobackupLabel(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `自动备份 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}