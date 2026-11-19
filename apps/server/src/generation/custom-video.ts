/**
 * 自定义端点的视频执行器。
 *
 * 视频侧的协议比图片杂得多，这里覆盖两种主流的：
 *   replicate   POST /predictions → 轮询 → output 是 mp4 地址
 *   openai      先查 /videos 或直接 POST 生成接口；若返回 job id 就轮询
 *
 * 认不出来的形状统一交给 extraBody + raw 兜底。宁可报一句能看懂的错，
 * 也不要假装成功。
 */

import type { GeneratedVideo, VideoGenerateParams } from "./types.js";
import { GenerationError } from "./utils.js";
import {
  buildAuth,
  buildUrl,
  pollUntilDone,
  readUpstreamError,
  type CustomEndpointConfig,
} from "./custom-endpoint.js";

const PROVIDER = "custom";

function harvestVideoUrl(body: unknown): string | null {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (!node) return;
    if (typeof node === "string") {
      if (/^https?:\/\/.+\.(mp4|webm|mov)(\?|$)/i.test(node)) found.push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === "object") {
      for (const v of Object.values(node as Record<string, unknown>)) walk(v);
    }
  };
  walk(body);
  return found[0] ?? null;
}

export async function generateVideoWithCustomEndpoint(
  cfg: CustomEndpointConfig,
  params: VideoGenerateParams,
): Promise<GeneratedVideo> {
  const { headers, query } = buildAuth(cfg);

  if (cfg.protocol === "replicate") {
    const input: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.duration != null ? { duration: params.duration } : {}),
      ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
      ...(params.inputImages?.length ? { image: params.inputImages[0] } : {}),
      ...cfg.extraBody,
    };
    const res = await fetch(buildUrl(cfg.baseUrl, "/predictions", query), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ version: params.model, input }),
    });
    if (!res.ok) throw await readUpstreamError(res, PROVIDER);
    const created = (await res.json()) as {
      urls?: { get?: string };
      id?: string;
      error?: unknown;
    };
    if (created.error) {
      throw new GenerationError(PROVIDER, "generation_failed", String(created.error));
    }
    const pollUrl =
      created.urls?.get ?? buildUrl(cfg.baseUrl, `/predictions/${created.id}`, {});
    const output = await pollUntilDone({
      url: pollUrl,
      headers,
      provider: PROVIDER,
      timeoutMs: 900_000,
      interpret: (raw) => {
        const b = raw as { status?: string; output?: unknown; error?: unknown };
        if (b.status === "failed" || b.status === "canceled") {
          return { done: false, failed: String(b.error ?? b.status) };
        }
        if (b.status === "succeeded") return { done: true, output: b.output };
        return { done: false };
      },
    });
    const url = harvestVideoUrl(output);
    if (!url) {
      throw new GenerationError(PROVIDER, "empty_output", "上游没返回视频地址");
    }
    return { url, mimeType: "video/mp4", width: 0, height: 0, durationSeconds: params.duration ?? 0 };
  }

  // openai / raw：先提交，按返回体判断是「同步出片」还是「给了个任务号要轮询」
  const submitPath = cfg.protocol === "raw" ? "" : "/videos/generations";
  const res = await fetch(buildUrl(cfg.baseUrl, submitPath, query), {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: params.model,
      prompt: params.prompt,
      ...(params.duration != null ? { duration: params.duration } : {}),
      ...(params.resolution ? { resolution: params.resolution } : {}),
      ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
      ...cfg.extraBody,
    }),
  });
  if (!res.ok) throw await readUpstreamError(res, PROVIDER);
  const body = (await res.json()) as Record<string, unknown>;

  const immediate = harvestVideoUrl(body);
  if (immediate) {
    return {
      url: immediate,
      mimeType: "video/mp4",
      width: 0,
      height: 0,
      durationSeconds: params.duration ?? 0,
    };
  }

  // 拿任务号去轮询。各家字段名不一样，挨个认一遍。
  const taskId = (body.id ?? body.task_id ?? body.request_id ?? body.job_id) as
    | string
    | undefined;
  if (!taskId) {
    throw new GenerationError(
      PROVIDER,
      "unsupported_response",
      `上游返回里既没有视频地址也没有任务号：${JSON.stringify(body).slice(0, 300)}`,
    );
  }
  const statusPath = (body.status_url as string | undefined) ??
    `/videos/generations/${taskId}`;
  const output = await pollUntilDone({
    url: statusPath.startsWith("http")
      ? statusPath
      : buildUrl(cfg.baseUrl, statusPath, query),
    headers,
    provider: PROVIDER,
    timeoutMs: 900_000,
    interpret: (raw) => {
      const b = raw as Record<string, unknown>;
      const status = String(b.status ?? b.state ?? "").toLowerCase();
      if (["failed", "error", "canceled", "cancelled"].includes(status)) {
        return { done: false, failed: String(b.error ?? status) };
      }
      if (["succeeded", "completed", "success", "done"].includes(status)) {
        return { done: true, output: b };
      }
      return { done: false };
    },
  });
  const url = harvestVideoUrl(output);
  if (!url) {
    throw new GenerationError(PROVIDER, "empty_output", "任务完成了但没找到视频地址");
  }
  return { url, mimeType: "video/mp4", width: 0, height: 0, durationSeconds: params.duration ?? 0 };
}