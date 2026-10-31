import { tool } from "langchain";
import { z } from "zod";

import { randomUUID } from "node:crypto";

import {
  brandPromptSuffix,
  checkBrandColors,
  fetchImageBytes,
  loadBrandKitConstraints,
} from "../../features/brand-kit/brand-enforcement.js";
import { generateImage } from "../../generation/image-generation.js";
import {
  type AvailableModel,
  getAvailableImageModels,
  getDefaultImageModelId,
  resolveImageProviderName,
} from "../../generation/providers/registry.js";

const DEFAULT_MODEL = "black-forest-labs/flux-kontext-pro";

/**
 * Build the zod schema dynamically from the models available in the registry.
 * Falls back to a plain string field when no providers are registered.
 */
function buildImageGenerateSchema(models: AvailableModel[]) {
  const modelIds = models.map((m) => m.id);
  // IMAGE_DEFAULT_MODEL wins (so the default can move without a code change), then the
  // historical constant, then whatever the first provider offers.
  const envDefault = getDefaultImageModelId();
  const defaultModel =
    envDefault && modelIds.includes(envDefault)
      ? envDefault
      : modelIds.includes(DEFAULT_MODEL)
        ? DEFAULT_MODEL
        : (modelIds[0] ?? DEFAULT_MODEL);

  const modelDescription = models.length
    ? `Model to use. Available:\n${models.map((m) => `- ${m.id}: ${m.displayName} — ${m.description}`).join("\n")}`
    : "Model identifier (no providers currently registered)";

  // z.enum needs [string, ...string[]], but we may have 0 models at test time.
  const modelField =
    modelIds.length >= 1
      ? z
          .enum(modelIds as [string, ...string[]])
          .default(defaultModel as (typeof modelIds)[number])
          .describe(modelDescription)
      : z.string().default(DEFAULT_MODEL).describe(modelDescription);

  return z.object({
    title: z
      .string()
      .min(1)
      .describe(
        "Short descriptive title for the generated image, used as metadata so the image content is understood without re-analysis",
      ),
    prompt: z.string().min(1).describe("Detailed image generation prompt"),
    model: modelField,
    aspectRatio: z
      .string()
      .optional()
      .default("1:1")
      .describe(
        "Aspect ratio (e.g. 1:1, 16:9, 9:16, 4:3, 3:4, 4:5, 5:4, 2:3, 3:2). Provider auto-normalizes unsupported ratios to nearest match.",
      ),
    quality: z
      .enum(["standard", "hd", "ultra"])
      .optional()
      .default("hd")
      .describe(
        "Image quality/resolution level. standard: ~1K fast preview, hd: ~2K production quality (default), ultra: ~4K print quality (not all models support this, will use max available).",
      ),
    outputFormat: z
      .enum(["png", "jpg", "webp"])
      .optional()
      .describe(
        "Output image format. PNG for transparency, JPG for photos, WebP for web.",
      ),
    // 模型有时把它写成单个字符串、或数组里套数组；严格 z.array(z.string())
    // 会直接抛 ToolInputParsingException，整轮 run 判失败（用户只看到"处理遇到问题"）。
    // 这里收下三种形态，统一在 runImageGenerate 里摊平。
    inputImages: z
      .union([z.string(), z.array(z.union([z.string(), z.array(z.string())]))])
      .optional()
      .describe(
        "Reference image URLs for editing/transformation. Google models accept up to 14, Flux models accept 1. Imagen 4 and Recraft V3 are text-only.",
      ),
    parentElementIds: z
      .array(z.string().min(1))
      .optional()
      .describe(
        "Canvas element IDs or reference asset IDs that informed this generation.",
      ),
    placementX: z
      .number()
      .optional()
      .describe(
        "Left edge x coordinate on canvas. Use inspect_canvas to determine position.",
      ),
    placementY: z
      .number()
      .optional()
      .describe(
        "Top edge y coordinate on canvas. Use inspect_canvas to determine position.",
      ),
    placementWidth: z
      .number()
      .optional()
      .default(512)
      .describe("Display width on canvas"),
    placementHeight: z
      .number()
      .optional()
      .default(512)
      .describe("Display height on canvas"),
    count: z
      .union([z.number(), z.string()])
      .optional()
      .describe(
        "这次要出几张图（1–4，默认 1）。方案确认卡上承诺了几张就填几张；会更慢，但一次交付一整套。",
      ),
  });
}

type ImageGenerateInput = {
  /** 这次要出几张（1–4）。缺省 1。 */
  count?: unknown;
  title: string;
  prompt: string;
  model: string;
  aspectRatio?: string;
  quality?: string;
  outputFormat?: string;
  inputImages?: string[];
  parentElementIds?: string[];
  placementX?: number;
  placementY?: number;
  placementWidth?: number;
  placementHeight?: number;
};

/**
 * 张数归一化。上限 4 是刻意的：一次调用要顺序等 N 个任务，
 * 超过 4 张很容易撞上工具超时，用户看到的是"失败了"而不是"出了 3 张"。
 */
export function normalizeImageCount(value: unknown): number {
  const MAX = 4;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(MAX, Math.max(1, Math.round(value)));
  }
  if (typeof value === "string") {
    const match = value.match(/\d+/);
    if (match) return Math.min(MAX, Math.max(1, Number(match[0])));
  }
  return 1;
}

export type ImageGenerateResult = {
  summary: string;
  title?: string;
  model?: string;
  elementId?: string;
  imageUrl?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  error?: string;
  jobId?: string;
  jobType?: "image_generation";
  placement?: { x: number; y: number; width: number; height: number };
  prompt?: string;
  parentElementIds?: string[];
  createdAt?: string;
  /** Colour audit against the bound brand kit, when one is in play. */
  brandCheck?: unknown;
  /** count > 1 时的全部结果（每项与单张结果同构） */
  images?: ImageGenerateResult[];
};

/**
 * Optional function to persist a generated image to OSS.
 * Accepts the ephemeral URL and returns a persistent signed URL.
 */
export type PersistImageFn = (
  sourceUrl: string,
  mimeType: string,
  prompt: string,
) => Promise<string>;

/**
 * Submit an image generation job and wait for it to complete.
 * Returns the final result: signed_url on success, error on failure.
 */
export type SubmitImageJobFn = (input: {
  prompt: string;
  title: string;
  model: string;
  aspectRatio: string;
  inputImages?: string[];
  quality?: string;
  parentElementIds?: string[];
}) => Promise<{
  jobId: string;
  elementId?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  error?: string;
}>;

/**
 * 把画布元素 id 解析成真正可用的参考图。
 *
 * 系列图能不能成立，全靠参考图。模型习惯把「上一张图」的元素 id 直接丢进 inputImages，
 * 而下游只认 http/data 开头的字符串，其余一律过滤——于是每张都从头重画，四张图互不相关，
 * 提示词里那句 "same badge from the reference image" 成了空话。
 */
export async function resolveCanvasImageRefs(
  client: { from: (table: string) => any },
  canvasId: string,
  refs: string[],
): Promise<string[]> {
  const needsLookup = refs.filter((ref) => !/^(https?:|data:)/.test(ref));
  if (needsLookup.length === 0) {
    return refs.filter((ref) => /^(https?:|data:)/.test(ref));
  }

  const { data } = await client
    .from("canvases")
    .select("content")
    .eq("id", canvasId)
    .single();
  const content = (data?.content ?? {}) as {
    elements?: Array<{
      id?: string;
      fileId?: string | null;
      isDeleted?: boolean;
    }>;
    files?: Record<string, { dataURL?: string; storageUrl?: string }>;
  };
  const elements = content.elements ?? [];
  const files = content.files ?? {};

  return refs
    .map((ref) => {
      if (/^(https?:|data:)/.test(ref)) return ref;
      const element = elements.find((el) => String(el.id) === ref);
      if (!element?.fileId) return null;
      const file = files[String(element.fileId)];
      return file?.dataURL ?? file?.storageUrl ?? null;
    })
    .filter((ref): ref is string => Boolean(ref));
}

export async function runImageGenerate(
  input: ImageGenerateInput,
  persistImage?: PersistImageFn,
  submitImageJob?: SubmitImageJobFn,
  attachmentMap?: Record<string, string>,
): Promise<ImageGenerateResult> {
  const t0 = Date.now();
  const lap = (label: string, extra?: Record<string, unknown>) => {
    console.log(
      `[generate_image] ${label} +${Date.now() - t0}ms`,
      extra ? JSON.stringify(extra) : "",
    );
  };

  // Resolve assetId references in inputImages to base64 data URIs
  if (input.inputImages?.length && attachmentMap) {
    input = {
      ...input,
      inputImages: input.inputImages.map((ref) => attachmentMap[ref] ?? ref),
    };
  }

  // Filter out invalid image references — only keep valid URLs.
  // Agent may pass canvas element IDs or unresolved assetIds that aren't
  // in the attachmentMap. These would cause Replicate 422 errors.
  if (input.inputImages?.length) {
    const validImages = input.inputImages.filter(
      (img) =>
        img.startsWith("http://") ||
        img.startsWith("https://") ||
        img.startsWith("data:"),
    );
    if (validImages.length !== input.inputImages.length) {
      lap("filtered_invalid_refs", {
        before: input.inputImages.length,
        after: validImages.length,
        dropped: input.inputImages.filter(
          (img) =>
            !img.startsWith("http://") &&
            !img.startsWith("https://") &&
            !img.startsWith("data:"),
        ),
      });
    }
    input =
      validImages.length > 0
        ? { ...input, inputImages: validImages }
        : { ...input, inputImages: [] };
  }

  // Job mode: submit to PGMQ and wait for worker to complete.
  //
  // count > 1 时顺序提交 N 个任务：一次一个任务仍然是"一张一任务"的世界观
  // （可单独重试、单独退款、失败不牵连），只是把排队这件事交给工具做，
  // 而不是指望模型记得连续调用 N 次。同一次 run 的产出在画布上自动成组。
  if (submitImageJob) {
    const count = normalizeImageCount(input.count);

    const submitOnce = async (): Promise<
      | { ok: true; result: ImageGenerateResult }
      | {
          ok: false;
          error: string;
          jobId?: string;
          safety?: boolean;
          timeout?: boolean;
        }
    > => {
      try {
        const jobResult = await submitImageJob({
          prompt: input.prompt,
          title: input.title,
          model: input.model,
          aspectRatio: input.aspectRatio ?? "1:1",
          ...(input.quality ? { quality: input.quality } : {}),
          ...(input.inputImages ? { inputImages: input.inputImages } : {}),
          ...(input.parentElementIds
            ? { parentElementIds: input.parentElementIds }
            : {}),
        });

        if (jobResult.error) {
          const isSafety = /safety system|rejected by the safety/i.test(
            jobResult.error,
          );
          return {
            ok: false,
            error: jobResult.error,
            ...(jobResult.jobId ? { jobId: jobResult.jobId } : {}),
            safety: isSafety,
            timeout: jobResult.error.includes("timed out"),
          };
        }

        const result: ImageGenerateResult = {
          summary: `Generated image (${jobResult.width ?? 0}x${jobResult.height ?? 0}) via ${input.model}`,
          title: input.title,
          model: input.model,
          prompt: input.prompt,
          ...(input.parentElementIds?.length
            ? { parentElementIds: input.parentElementIds }
            : {}),
          createdAt: new Date().toISOString(),
          ...(jobResult.elementId != null
            ? { elementId: jobResult.elementId }
            : {}),
          imageUrl: jobResult.imageUrl ?? "",
          mimeType: jobResult.mimeType ?? "image/png",
          ...(jobResult.width != null ? { width: jobResult.width } : {}),
          ...(jobResult.height != null ? { height: jobResult.height } : {}),
        };
        if (input.placementX != null && input.placementY != null) {
          result.placement = {
            x: input.placementX,
            y: input.placementY,
            width: input.placementWidth ?? 512,
            height: input.placementHeight ?? 512,
          };
        }
        return { ok: true, result };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return { ok: false, error: message };
      }
    };

    const results: ImageGenerateResult[] = [];
    let lastError: { error: string; jobId?: string; timeout?: boolean } | null =
      null;

    for (let index = 0; index < count; index++) {
      lap("job_submit", { model: input.model, index, count });
      const outcome = await submitOnce();

      if (!outcome.ok) {
        // 安全拦截立刻停：同一个 prompt 再来一次还是被拦，浪费额度
        if (outcome.safety) {
          return {
            summary:
              "内容被安全策略拦截：这幅画面描述触发了平台安全规则（常见于真实角色名、品牌冲突或暴力场面）。请换一种原创角色/更含蓄的描述再试一次。",
            error: outcome.error,
            ...(outcome.jobId ? { jobId: outcome.jobId } : {}),
            jobType: "image_generation" as const,
          };
        }
        lastError = {
          error: outcome.error,
          ...(outcome.jobId ? { jobId: outcome.jobId } : {}),
          ...(outcome.timeout ? { timeout: true } : {}),
        };
        // 超时说明图还在路上，继续排队只会堆积，停在这里
        if (outcome.timeout) break;
        continue;
      }

      lap("job_complete", { jobId: outcome.result.jobId ?? "", index });
      results.push(outcome.result);
    }

    if (results.length === 0) {
      const message = lastError?.error ?? "Unknown error";
      const isTimeout = lastError?.timeout === true;
      return {
        summary: isTimeout
          ? `Image is still being generated by the server. It will automatically appear on the canvas once ready — no action needed from the user.`
          : `Image generation failed with model ${input.model}: ${message}. Consider trying a different model or simplifying the prompt.`,
        error: message,
        ...(lastError?.jobId ? { jobId: lastError.jobId } : {}),
        jobType: "image_generation" as const,
      };
    }

    const first = results[0]!;
    if (results.length === 1) return first;

    const requested = count;
    const short = results.length < requested;
    return {
      ...first,
      summary:
        `Generated ${results.length} of ${requested} images via ${input.model}` +
        (short
          ? `（有 ${requested - results.length} 张没出成，可用同样的描述补跑）`
          : "，已按同一次生成成组放在画布上。"),
      images: results,
    };
  }

  // Direct generation: resolve provider from model ID via registry
  try {
    lap("direct_generate_start", { model: input.model });
    const providerName = resolveImageProviderName(input.model);
    const result = await generateImage(providerName, {
      prompt: input.prompt,
      model: input.model,
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
      ...(input.quality ? { quality: input.quality as any } : {}),
      ...(input.outputFormat
        ? { outputFormat: input.outputFormat as any }
        : {}),
      ...(input.inputImages?.length ? { inputImages: input.inputImages } : {}),
    });
    lap("direct_generate_done", { width: result.width, height: result.height });

    let imageUrl = result.url;
    if (persistImage) {
      try {
        imageUrl = await persistImage(
          result.url,
          result.mimeType,
          input.prompt,
        );
        lap("persist_image_done");
      } catch {
        // Fall back to ephemeral URL if upload fails
      }
    }

    const directResult: ImageGenerateResult = {
      summary: `Generated image (${result.width}x${result.height}) via ${input.model}`,
      title: input.title,
      imageUrl,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      model: input.model,
      prompt: input.prompt,
      ...(input.parentElementIds?.length
        ? { parentElementIds: input.parentElementIds }
        : {}),
      createdAt: new Date().toISOString(),
    };
    if (input.placementX != null && input.placementY != null) {
      directResult.placement = {
        x: input.placementX,
        y: input.placementY,
        width: input.placementWidth ?? 512,
        height: input.placementHeight ?? 512,
      };
    }
    return directResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      summary: `Image generation failed: ${message}`,
      error: message,
    };
  }
}

export function createImageGenerateTool(deps?: {
  persistImage?: PersistImageFn;
  submitImageJob?: SubmitImageJobFn;
  /** Override for testing — defaults to querying the provider registry. */
  availableModels?: AvailableModel[];
  /** Brand kit bound to this conversation, if any. */
  brandKitId?: string | null;
  createUserClient?: (accessToken: string) => any;
}) {
  const models = deps?.availableModels ?? getAvailableImageModels();

  const modelSummary = models.length
    ? models.map((m) => `${m.displayName} (${m.id})`).join(", ")
    : "No models available";

  return tool(
    async (input: ImageGenerateInput, config) => {
      const attachmentMap = (config as any)?.configurable
        ?.user_attachment_map as Record<string, string> | undefined;
      const configuredParentElementIds = (config as any)?.configurable
        ?.parent_element_ids as string[] | undefined;
      const inputWithLineage =
        configuredParentElementIds?.length && !input.parentElementIds?.length
          ? { ...input, parentElementIds: configuredParentElementIds }
          : input;

      // Brand kit is applied here, not left to the model's memory: colours and fonts
      // go into the prompt, logos become reference images.
      let kitColors: string[] = [];
      let prepared = inputWithLineage;
      const accessToken = (config as any)?.configurable?.access_token as
        | string
        | undefined;
      if (deps?.brandKitId && deps.createUserClient && accessToken) {
        try {
          const client = deps.createUserClient(accessToken);
          const constraints = await loadBrandKitConstraints(
            client,
            deps.brandKitId,
          );
          if (constraints) {
            kitColors = constraints.colors.map((color) => color.hex);
            const logos = constraints.logoUrls.slice(0, 3);
            const existing = (input.inputImages ?? []).filter(Boolean);
            const merged = [
              ...logos,
              ...existing.filter((url) => !logos.includes(url)),
            ];
            prepared = {
              ...inputWithLineage,
              prompt: `${input.prompt}\n\n${brandPromptSuffix(constraints)}`,
              ...(merged.length > 0 ? { inputImages: merged } : {}),
            };
          }
        } catch {
          // A kit that cannot be read must not block generation.
        }
      }

      // 摊平 inputImages：允许模型给 "url" / ["url"] / [["url","url2"]]
      const flattenRefs = (value: unknown): string[] | undefined => {
        if (value == null) return undefined;
        const out: string[] = [];
        const walk = (v: unknown) => {
          if (typeof v === "string") {
            const trimmed = v.trim();
            if (trimmed) out.push(trimmed);
          } else if (Array.isArray(v)) {
            for (const item of v) walk(item);
          }
        };
        walk(value);
        return out.length > 0 ? out : undefined;
      };
      const normalizedRefs = flattenRefs(
        (prepared as { inputImages?: unknown }).inputImages,
      );
      prepared = {
        ...prepared,
        ...(normalizedRefs ? { inputImages: normalizedRefs } : {}),
      };

      // 先把 assetId（用户上传的参考图）换成 dataURL，再解析画布元素 id —— 顺序不能反。
      // resolveCanvasImageRefs 只保留 http:/data: 开头的字符串，assetId 既不是元素 id
      // 也不是 URL，先解析就会被整批丢掉：用户的参考图永远到不了模型，工具还返回 success。
      if (prepared.inputImages?.length && attachmentMap) {
        prepared = {
          ...prepared,
          inputImages: prepared.inputImages.map(
            (ref) => attachmentMap[ref] ?? ref,
          ),
        };
      }

      // 再把元素 id 换成真图：不然下游会当非法 URL 全丢掉，系列图就散了。
      const canvasId = (config as any)?.configurable?.canvas_id as
        | string
        | undefined;
      if (
        canvasId &&
        prepared.inputImages?.length &&
        deps?.createUserClient &&
        accessToken
      ) {
        try {
          const client = deps.createUserClient(accessToken);
          const resolved = await resolveCanvasImageRefs(
            client,
            canvasId,
            prepared.inputImages,
          );
          prepared = {
            ...prepared,
            inputImages: [...new Set(resolved)],
          };
        } catch {
          // 解析不了就按原样走，别让参考图解析挡住出图。
        }
      }

      const result = await runImageGenerate(
        prepared,
        deps?.persistImage,
        deps?.submitImageJob,
        attachmentMap,
      );

      // Verify instead of trusting: report a measurable colour distance.
      if (kitColors.length > 0 && result.imageUrl) {
        const bytes = await fetchImageBytes(result.imageUrl);
        if (bytes) {
          const brandCheck = await checkBrandColors(bytes, kitColors);
          const note = brandCheck.offBrand
            ? `\n\n⚠️ 品牌色校验未通过：${brandCheck.note} 已生成的主色：${brandCheck.palette
                .slice(0, 4)
                .map((entry) => entry.hex)
                .join("、")}。可以重新生成或调整提示词后再出。`
            : `\n\n品牌色校验：${brandCheck.note}`;
          return {
            ...result,
            summary: `${result.summary}${note}`,
            brandCheck,
          };
        }
      }
      return result;
    },
    {
      name: "generate_image",
      description: `Generate an image using AI. Available models: ${modelSummary}. Returns the generated image URL.`,
      schema: buildImageGenerateSchema(models),
    },
  );
}
