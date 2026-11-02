/**
 * SVG 瘦身 Worker。
 *
 * svgo 是纯 JS 字符串处理，多 pass 在一张 1.8MB 的 SVG 上要跑几百毫秒。
 * 放主线程就是导出时整页卡住；放 Worker 里主线程只负责拼 DOM。
 *
 * 优化失败不算错：把原稿原样送回去（宁可文件大，不能导不出来）。
 */
import { optimize } from "svgo/browser";

export type OptimizeRequest = { id: number; markup: string };
export type OptimizeResponse =
  | { id: number; ok: true; markup: string; optimized: boolean }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<OptimizeRequest>) => {
  const { id, markup } = event.data;
  try {
    const result = optimize(markup, { multipass: true, floatPrecision: 2 });
    const better = result.data.length > 0 && result.data.length < markup.length;
    const response: OptimizeResponse = {
      id,
      ok: true,
      markup: better ? result.data : markup,
      optimized: better,
    };
    self.postMessage(response);
  } catch (error) {
    const response: OptimizeResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
