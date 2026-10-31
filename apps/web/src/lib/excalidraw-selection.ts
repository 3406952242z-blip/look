/**
 * 读画布选中项。
 *
 * Excalidraw 的 imperative API 里**没有** getSelection —— 那是 React 组件层的概念。
 * 选中状态在 appState.selectedElementIds（id → true）。之前代码里写 `api.getSelection?.()`
 * 永远返回 undefined，于是「派生尺寸」永远提示"先选中一张图"，AI 工具栏的选中数永远是 0，
 * 批量导出/SVG 导出永远走"导出全部"。这类错误编译能过、单测纯函数也能过，只有真机点一次才看得见。
 */

type SelectionApi = {
  getAppState?: () =>
    | { selectedElementIds?: Record<string, boolean> }
    | undefined;
  getSceneElements?: () => unknown[];
};

export function readSelectedIds(api: SelectionApi): string[] {
  const ids = api.getAppState?.()?.selectedElementIds;
  if (!ids) return [];
  return Object.entries(ids)
    .filter(([, selected]) => selected === true)
    .map(([id]) => id);
}

export function readSelectedElements<
  T extends { id: string; isDeleted?: boolean },
>(api: SelectionApi): T[] {
  const ids = new Set(readSelectedIds(api));
  if (ids.size === 0) return [];
  const scene = (api.getSceneElements?.() ?? []) as T[];
  return scene.filter((element) => ids.has(element.id) && !element.isDeleted);
}
