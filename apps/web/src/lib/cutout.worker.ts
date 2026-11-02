/**
 * 去背的 worker：模型在后台线程里跑，主线程继续能画能点。
 *
 * 之前把 @imgly/background-removal 直接放在页面里调，第一次点「去背」整页会卡死
 * 几十秒（要下模型 + 建 ONNX 会话），用户以为崩了。搬进 worker 后 UI 至少能转。
 */
import { removeBackground } from "@imgly/background-removal";

type Request = { id: string; buffer: ArrayBuffer; mimeType: string };

self.onmessage = async (event: MessageEvent<Request>) => {
  const { id, buffer, mimeType } = event.data;
  const post = (
    payload: Record<string, unknown>,
    transfer?: Transferable[],
  ) => {
    (self as unknown as Worker).postMessage({ id, ...payload }, transfer ?? []);
  };
  try {
    const source = new Blob([buffer], { type: mimeType || "image/png" });
    const output = await removeBackground(source, {
      output: { format: "image/png" },
      progress: (key: string, current: number, total: number) => {
        post({ type: "progress", key, current, total });
      },
    });
    const out = await output.arrayBuffer();
    post({ type: "done", buffer: out }, [out]);
  } catch (error) {
    post({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
