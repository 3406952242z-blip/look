import sharp from "sharp";

import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import { GenerationError, fetchAsBase64 } from "../utils.js";

/**
 * Alibaba DashScope (Bailian) image provider.
 *
 * Protocol notes (verified 2026-10-26):
 * - NOT OpenAI-compatible: `compatible-mode` rejects these models
 *   ("Unsupported model ... for OpenAI compatibility mode").
 * - Uses the native SYNC endpoint:
 *   POST /api/v1/services/aigc/multimodal-generation/generation
 *   body: { model, input: { messages: [{ role, content: [{ text }] }] },
 *           parameters: { size: "W*H", n } }
 * - Response: output.choices[0].message.content[0].image = signed OSS URL
 *   (we download it server-side to a dataURL — OSS links have no CORS).
 */
const MODEL_PREFIX = "qwen-image-";

// Only models that returned a real image in probe_qwen_batch are listed here
// (MODELS.md rule: verify before shipping). Extend after each batch probe.
const QWEN_IMAGE_MODELS: readonly ModelInfo[] = [
  {
    id: "qwen-image-3.0",
    displayName: "Qwen Image 3.0",
    description:
      "Alibaba's flagship image model — strong Chinese text rendering and instruction following.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "qwen-image-3.0-pro",
    displayName: "Qwen Image 3.0 Pro",
    description: "Highest-fidelity Qwen image model — detail and typography.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "qwen-image-2.1-pro",
    displayName: "Qwen Image 2.1 Pro",
    description: "Balanced quality/speed, strong prompt adherence.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "qwen-image-2.0-pro",
    displayName: "Qwen Image 2.0 Pro",
    description: "Reliable text-to-image with clean composition.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "qwen-image-2.0",
    displayName: "Qwen Image 2.0",
    description: "Fast Qwen image generation (~3s).",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "wan2.7-image-pro",
    displayName: "Wan 2.7 Image Pro",
    description: "WanX lineage — photographic realism and lighting.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "wan2.7-image",
    displayName: "Wan 2.7 Image",
    description: "WanX fast general image generation.",
    iconUrl: "https://github.com/alibaba.png",
  },
  {
    id: "z-image-turbo",
    displayName: "Z Image Turbo",
    description: "Ultra-fast draft image model (~4s).",
    iconUrl: "https://github.com/alibaba.png",
  },
];

// Official qwen-image sizes; unknown ratios fall back to square.
const SIZE_MAP: Record<string, string> = {
  "1:1": "1328*1328",
  // 3:4 / 4:3 是海报与封面最常用的比例，之前没进表 → 静默退回 1:1 方图，
  // 委托里写 3:4 的海报出来全是方的。DashScope 这档用 1140*1472 / 1472*1140。
  "3:4": "1140*1472",
  "4:3": "1472*1140",
  "16:9": "1664*928",
  "9:16": "928*1664",
};

const DEFAULT_SIZE = "1024*1024";
const ENDPOINT_DEFAULT =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";

export class QwenImageProvider implements ImageProvider {
  readonly name = "qwen";
  readonly models = QWEN_IMAGE_MODELS;

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    const model = params.model;
    if (!this.models.some((m) => m.id === model)) {
      throw new GenerationError(
        this.name,
        "model_not_found",
        `Unknown Qwen image model: ${model}`,
      );
    }
    const apiKey = process.env.QWEN_IMAGE_API_KEY?.trim();
    if (!apiKey) {
      throw new GenerationError(
        this.name,
        "not_configured",
        "QWEN_IMAGE_API_KEY is not configured",
      );
    }
    const endpoint =
      process.env.QWEN_IMAGE_BASE_URL?.trim() || ENDPOINT_DEFAULT;
    const size = SIZE_MAP[params.aspectRatio ?? "1:1"] ?? DEFAULT_SIZE;

    const content: Array<Record<string, string>> = [];
    // Image-to-image (verified): qwen-image-2.0* / 2.1-pro accept [{image},{text}].
    // qwen-image-3.0 rejects image input (400) — text-to-image only。
    // 以前这里对 3.0 是「悄悄丢掉参考图继续出图」，用户拿到的是一张与所选图
    // 毫无关系的图，还以为「血缘」坏了。现在把冲突说出来，别假装成功。
    const wantsReference = Boolean(params.inputImages?.length);
    const supportsReference = !model.startsWith("qwen-image-3.0");
    if (wantsReference && !supportsReference) {
      throw new GenerationError(
        this.name,
        "model_no_reference",
        `${model} 不支持参考图（同一请求带 ${params.inputImages?.length} 张）。改用 qwen-image-2.1-pro 或 qwen-image-2.0-pro 才能按选中的图重画。`,
      );
    }
    if (wantsReference) {
      for (const url of params.inputImages ?? []) {
        content.push({ image: url });
      }
    }
    content.push({ text: params.prompt });
    const body = JSON.stringify({
      model,
      input: { messages: [{ role: "user", content }] },
      parameters: { size, n: 1 },
    });

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: ["Bearer", apiKey].join(" "),
          "Content-Type": "application/json",
        },
        body,
      });
    } catch (err) {
      throw new GenerationError(
        this.name,
        "api_error",
        err instanceof Error ? err.message : "Qwen request failed",
      );
    }

    const text = await res.text();
    if (!res.ok) {
      throw new GenerationError(
        this.name,
        "api_error",
        `Qwen API ${res.status}: ${text.slice(0, 240)}`,
      );
    }

    let imageUrl = "";
    try {
      const json = JSON.parse(text);
      imageUrl = json.output?.choices?.[0]?.message?.content?.[0]?.image ?? "";
    } catch {
      /* fall through to no_output */
    }
    if (!imageUrl) {
      throw new GenerationError(
        this.name,
        "no_output",
        "Qwen returned no image",
      );
    }

    // Download server-side to dodge OSS CORS when the browser renders it.
    const { data, mimeType } = await fetchAsBase64(this.name, imageUrl);
    const metadata = await sharp(Buffer.from(data, "base64")).metadata();
    if (!metadata.width || !metadata.height) {
      throw new GenerationError(
        this.name,
        "no_output",
        "Image without dimensions",
      );
    }
    return {
      url: `data:${mimeType};base64,${data}`,
      mimeType,
      width: metadata.width,
      height: metadata.height,
    };
  }
}
