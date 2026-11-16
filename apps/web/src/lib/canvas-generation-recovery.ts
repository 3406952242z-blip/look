"use client";

/**
 * 重新打开画布时，认领上一次没跑完的生图作业。
 *
 * 病根：占位框是靠前端 promise 收尾的——生成途中切页、刷新、崩溃，收尾就永远
 * 不会执行，画布上留下一个永久「正在生成图片...」的空框。用户看到的就是
 * 「图片长时间没生成出来」加一个僵尸框。
 *
 * 现在占位框带着 jobId 落进画布数据里，作业本身在服务端排队跑。重进画布时：
 *   - 有 jobId 且没超龄 → 继续等它，出图后就地替换占位框
 *   - 有 jobId 但作业已死 → 清掉占位框，告诉用户结果
 *   - 没 jobId（老数据）→ 直接清掉
 *
 * 第二条路径：右侧「AI 生成图片」面板不插占位框，它是把 jobId 写进自己的
 * image-generator 元素里（customData.type === "image-generator"，扁平结构）。
 * 这条路以前完全没人收尾——刷新之后那块元素要么消失、要么永远转圈。
 */

import { insertImageOnCanvas } from "./canvas-elements";
import { getImageGeneratorData } from "./canvas-image-generator";
import {
  listPendingGenerations,
  removeGeneratingPlaceholder,
} from "./canvas-generation";
import { waitImageJob } from "./server-api";

/** 超过这个时长的占位框一律视为死账，不再无限等待。 */
const STALE_MS = 15 * 60 * 1000;

type ExcalidrawLike = {
  getSceneElements: () => readonly any[];
  getAppState: () => any;
  updateScene: (scene: { elements: any[]; captureUpdate?: string }) => void;
};

/** 「AI 生成图片」面板留下的、状态还停在 generating 的元素。 */
type StuckGenerator = {
  elementId: string;
  jobId?: string;
  startedAt?: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

function listStuckGenerators(api: ExcalidrawLike): StuckGenerator[] {
  const out: StuckGenerator[] = [];
  for (const el of api.getSceneElements() as any[]) {
    if (el?.isDeleted) continue;
    const gen = getImageGeneratorData(el);
    if (!gen || gen.status !== "generating") continue;
    out.push({
      elementId: el.id,
      ...(gen.jobId ? { jobId: gen.jobId as string } : {}),
      ...(typeof gen.startedAt === "number" ? { startedAt: gen.startedAt } : {}),
      x: el.x ?? 0,
      y: el.y ?? 0,
      width: el.width ?? 600,
      height: el.height ?? 600,
    });
  }
  return out;
}

/** 删掉一个元素（就地标记，不重排场景）。 */
function dropElement(api: ExcalidrawLike, elementId: string) {
  api.updateScene({
    elements: (api.getSceneElements() as any[]).map((el) =>
      el.id === elementId
        ? {
            ...el,
            isDeleted: true,
            version: (el.version ?? 1) + 1,
            versionNonce: Math.floor(Math.random() * 2_000_000_000),
          }
        : el,
    ),
    captureUpdate: "IMMEDIATELY",
  });
}

export type RecoverOutcome = {
  resumed: number;
  cleaned: number;
  failed: number;
};

/**
 * 就地清掉一个占位框（不插入任何替换元素）。
 */
function dropPlaceholder(api: ExcalidrawLike, elementIds: string[]) {
  removeGeneratingPlaceholder(api, { elementIds, rectId: elementIds[0] ?? "" });
}

/**
 * 扫描并处理残留占位框。返回取消函数，画布卸载时应调用。
 */
export function recoverPendingGenerations(
  api: ExcalidrawLike,
  accessToken: string,
  onNotice?: (text: string, kind: "ok" | "error") => void,
): () => void {
  const pending = listPendingGenerations(api);

  let stopped = false;
  const outcome: RecoverOutcome = { resumed: 0, cleaned: 0, failed: 0 };

  for (const item of pending) {
    const age = Date.now() - (item.startedAt || 0);
    // 老数据没有 jobId，或已经躺了 15 分钟以上：不再假装它还在跑
    if (!item.jobId || age > STALE_MS) {
      dropPlaceholder(api, item.elementIds);
      outcome.cleaned += 1;
      continue;
    }

    outcome.resumed += 1;
    void (async () => {
      try {
        const result = await waitImageJob(accessToken, item.jobId as string, {
          shouldStop: () => stopped,
        });
        if (stopped) return;
        // 出图了就替换到原来的落点上，视觉上跟当场生成一样
        dropPlaceholder(api, item.elementIds);
        await insertImageOnCanvas(
          api as any,
          {
            type: "image",
            url: result.url,
            mimeType: result.mimeType,
            width: result.width,
            height: result.height,
            placement: { x: item.x, y: item.y, width: 600, height: 600 },
          } as any,
          [],
        );
      } catch (error) {
        if (stopped) return;
        outcome.failed += 1;
        dropPlaceholder(api, item.elementIds);
        const reason =
          error && typeof error === "object" && "message" in error
            ? String((error as { message?: unknown }).message || "")
            : "";
        onNotice?.(reason || "上次的生成没有完成", "error");
      }
    })();
  }

  // 面板路径：状态还停在 generating 的元素
  for (const stuck of listStuckGenerators(api)) {
    const age = Date.now() - (stuck.startedAt || 0);
    if (!stuck.jobId || age > STALE_MS) {
      dropElement(api, stuck.elementId);
      outcome.cleaned += 1;
      continue;
    }
    outcome.resumed += 1;
    void (async () => {
      try {
        const result = await waitImageJob(accessToken, stuck.jobId as string, {
          shouldStop: () => stopped,
        });
        if (stopped) return;
        dropElement(api, stuck.elementId);
        await insertImageOnCanvas(
          api as any,
          {
            type: "image",
            url: result.url,
            mimeType: result.mimeType,
            width: result.width,
            height: result.height,
            placement: {
              x: stuck.x,
              y: stuck.y,
              width: Math.max(stuck.width, 256),
              height: Math.max(stuck.height, 256),
            },
          } as any,
          [],
        );
      } catch (error) {
        if (stopped) return;
        outcome.failed += 1;
        dropElement(api, stuck.elementId);
        const reason =
          error && typeof error === "object" && "message" in error
            ? String((error as { message?: unknown }).message || "")
            : "";
        onNotice?.(reason || "上次的生成没有完成", "error");
      }
    })();
  }

  if (outcome.cleaned > 0) {
    onNotice?.("已清理上次未完成的生成", "ok");
  }

  return () => {
    stopped = true;
  };
}
