"use client";

/**
 * 重新打开画布时，认领上一次没跑完的生图作业。
 *
 * 病根：占位框是靠前端 promise 收尾的——生成途中切页、刷新、崩溃，收尾就永远
 * 不会执行，画布上留下一个永久「正在生成图片...」的空框。用户看到的就是
 * 「图片长时间没生成出来」加一个僵尸框。
 *
 * 现在占位框带着 jobId 落进画布数据里，作业本身在服务端排队跑。重进画布时：
 *   - 有 jobId → 问服务端真实状态。成功就补落图（哪怕已经躺了两小时），
 *     还在排队就继续等，真失败了才清掉并说明原因
 *   - 没有 jobId，但有幂等键和原始提示词 → 用同一个键重发，把「其实已经建好、
 *     只是回执丢了」的作业找回来，不重复生成也不重复扣费
 *   - 什么都没有（老数据）→ 清掉，不留一个假进度
 *
 * 以前这里按「躺了 15 分钟」直接判死：图明明已经生成好、只是前端没拿到回执，
 * 也被当成失败抹掉。用户看到的就是「图没了」加一句含糊的报错。
 *
 * 第二条路径：右侧「AI 生成图片」面板不插占位框，它是把 jobId 写进自己的
 * image-generator 元素里（customData.type === "image-generator"，扁平结构）。
 * 这条路以前完全没人收尾——刷新之后那块元素要么消失、要么永远转圈。
 */

import { insertImageOnCanvas } from "./canvas-elements";
import {
  listPendingGenerations,
  removeGeneratingPlaceholder,
} from "./canvas-generation";
import { getImageGeneratorData } from "./canvas-image-generator";
import { submitImageJob, waitImageJob } from "./server-api";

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
      ...(typeof gen.startedAt === "number"
        ? { startedAt: gen.startedAt }
        : {}),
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

function reasonOf(error: unknown, fallback: string): string {
  const reason =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message || "")
      : "";
  return reason || fallback;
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

  /** 拿到 jobId 之后统一收尾：出图就落到原来的位置，失败就说清原因。 */
  const finish = async (
    jobId: string,
    place: { x: number; y: number; width: number; height: number },
    elementIds: string[],
    mode: "placeholder" | "generator",
  ) => {
    try {
      const result = await waitImageJob(accessToken, jobId, {
        shouldStop: () => stopped,
      });
      if (stopped) return;
      // 出图了就替换到原来的落点上，视觉上跟当场生成一样
      if (mode === "placeholder") dropPlaceholder(api, elementIds);
      else dropElement(api, elementIds[0] as string);
      await insertImageOnCanvas(
        api as any,
        {
          type: "image",
          url: result.url,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
          placement: {
            x: place.x,
            y: place.y,
            width: Math.max(place.width, 256),
            height: Math.max(place.height, 256),
          },
        } as any,
        [],
      );
    } catch (error) {
      if (stopped) return;
      outcome.failed += 1;
      if (mode === "placeholder") dropPlaceholder(api, elementIds);
      else dropElement(api, elementIds[0] as string);
      onNotice?.(reasonOf(error, "上次的生成没有完成"), "error");
    }
  };

  for (const item of pending) {
    const place = { x: item.x, y: item.y, width: 600, height: 600 };

    if (item.jobId) {
      outcome.resumed += 1;
      void finish(item.jobId, place, item.elementIds, "placeholder");
      continue;
    }

    // 没有作业编号：当时若留了幂等键和原始提示词，用同一个键重发一次，
    // 就能把「其实已经建好、只是回执丢了」的作业找回来。
    if (item.canReplay !== false && item.clientOperationId && item.prompt) {
      outcome.resumed += 1;
      const replay = {
        prompt: item.prompt,
        clientOperationId: item.clientOperationId,
      };
      void (async () => {
        try {
          const jobId = await submitImageJob(accessToken, {
            prompt: replay.prompt,
            clientOperationId: replay.clientOperationId,
            ...(item.aspectRatio ? { aspectRatio: item.aspectRatio } : {}),
            ...(item.model ? { model: item.model } : {}),
          });
          if (stopped) return;
          await finish(jobId, place, item.elementIds, "placeholder");
        } catch (error) {
          if (stopped) return;
          outcome.failed += 1;
          dropPlaceholder(api, item.elementIds);
          onNotice?.(reasonOf(error, "上次的生成没能找回"), "error");
        }
      })();
      continue;
    }

    // 老数据：不留假进度
    dropPlaceholder(api, item.elementIds);
    outcome.cleaned += 1;
  }

  // 面板路径：状态还停在 generating 的元素
  for (const stuck of listStuckGenerators(api)) {
    if (!stuck.jobId) {
      dropElement(api, stuck.elementId);
      outcome.cleaned += 1;
      continue;
    }
    outcome.resumed += 1;
    void finish(
      stuck.jobId,
      {
        x: stuck.x,
        y: stuck.y,
        width: Math.max(stuck.width, 256),
        height: Math.max(stuck.height, 256),
      },
      [stuck.elementId],
      "generator",
    );
  }

  if (outcome.cleaned > 0) {
    onNotice?.("已清理上次未完成的生成", "ok");
  }

  return () => {
    stopped = true;
  };
}
