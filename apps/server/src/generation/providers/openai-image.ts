import OpenAI, { toFile } from "openai";
import sharp from "sharp";

import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import { GenerationError, fetchAsBase64 } from "../utils.js";

const MODEL_PREFIX = "openai-official/";
const ICON_OPENAI = "https://github.com/openai.png";

const OPENAI_IMAGE_MODELS: readonly ModelInfo[] = [
  {
    id: `${MODEL_PREFIX}gpt-image-2.5-sunburst`,
    displayName: "GPT Image 2.5 Sunburst",
    description:
      "OpenAI's highest-quality image generation and precise multi-image editing.",
    iconUrl: ICON_OPENAI,
  },
  {
    id: `${MODEL_PREFIX}gpt-image-2.5-flare`,
    displayName: "GPT Image 2.5 Flare",
    description: "Fast, high-quality image generation and multi-image editing.",
    iconUrl: ICON_OPENAI,
  },
  {
    id: `${MODEL_PREFIX}gpt-image-2`,
    displayName: "GPT Image 2",
    description: "Image generation and editing with flexible image sizes.",
    iconUrl: ICON_OPENAI,
  },
  {
    id: `${MODEL_PREFIX}gemini-3.1-flash-image`,
    displayName: "Gemini 3.1 Flash Image",
    description:
      "Google's Nano Banana-class image model — fast, strong text rendering and style control.",
    iconUrl: "https://github.com/google.png",
  },
];

// All sizes are multiples of 16 and stay within the current Image API pixel limits.
const SQUARE_SIZES = ["1024x1024", "2048x2048", "2880x2880"] as const;
const SIZES: Record<string, readonly [string, string, string]> = {
  "1:1": SQUARE_SIZES,
  "16:9": ["1280x720", "2048x1152", "3840x2160"],
  "9:16": ["720x1280", "1152x2048", "2160x3840"],
  "4:3": ["1152x864", "2048x1536", "3200x2400"],
  "3:4": ["864x1152", "1536x2048", "2400x3200"],
};

function imageSize(params: ImageGenerateParams): string {
  const sizes = SIZES[params.aspectRatio ?? "1:1"] ?? SQUARE_SIZES;
  const qualityIndex =
    params.quality === "standard" ? 0 : params.quality === "ultra" ? 2 : 1;
  return sizes[qualityIndex] ?? SQUARE_SIZES[1];
}

/** Parse a PNG data URL into a File suitable for the images.edit mask param. */
async function dataUrlToMaskFile(dataUrl: string) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0 || !dataUrl.startsWith("data:")) {
    throw new GenerationError(
      "openai",
      "invalid_mask",
      "Mask must be a data URL",
    );
  }
  const mime = dataUrl.slice(5, comma).split(";")[0] || "image/png";
  const ext = mime.includes("png")
    ? "png"
    : mime.includes("webp")
      ? "webp"
      : "jpg";
  return toFile(
    Buffer.from(dataUrl.slice(comma + 1), "base64"),
    `mask.${ext}`,
    {
      type: mime,
    },
  );
}

export class OpenAIImageProvider implements ImageProvider {
  readonly name = "openai";
  readonly models = OPENAI_IMAGE_MODELS;
  private client: OpenAI;
  private readonly baseURL: string | undefined;
  private readonly primaryApiKey: string;
  private geminiClient: OpenAI | null = null;

  /**
   * allowCustomModels：BYO 渠道（用户自己的 base + key）下，模型名由对面服务商决定，
   * 不认识的名字也应该原样透传，不能用我们内置的四个模型把人家挡在门外。
   */
  private readonly allowCustomModels: boolean;

  constructor(apiKey: string, baseURL?: string, allowCustomModels = false) {
    this.allowCustomModels = allowCustomModels;
    // Hard timeout: relays (quya etc.) occasionally hang instead of erroring;
    // without this the request waits forever and the UI shows no feedback.
    this.primaryApiKey = apiKey;
    this.baseURL = baseURL;
    this.client = new OpenAI({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      timeout: 90_000,
      maxRetries: 1,
    });
  }

  /**
   * gemini-3.1-flash-image ships with its OWN relay key (single-model grant,
   * GEMINI_IMAGE_API_KEY). Fall back to the primary key when unset.
   */
  private warned = new Set<string>();

  /** 同一条降级提示只打一次，别把日志刷成噪音。 */
  private warnOnce(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    console.warn(message);
  }

  private clientFor(model: string): OpenAI {
    if (model !== "gemini-3.1-flash-image") return this.client;
    const geminiKey = process.env.GEMINI_IMAGE_API_KEY?.trim();
    if (!geminiKey) return this.client;
    if (!this.geminiClient) {
      // gemini 模型常与主 relay 不同家（如只授予单模型的第三方中转），
      // 需要自己的 base：GEMINI_IMAGE_API_BASE，缺省才回落到主 base。
      const geminiBase =
        process.env.GEMINI_IMAGE_API_BASE?.trim() || this.baseURL;
      this.geminiClient = new OpenAI({
        apiKey: geminiKey,
        ...(geminiBase ? { baseURL: geminiBase } : {}),
        timeout: 90_000,
        maxRetries: 1,
      });
    }
    return this.geminiClient;
  }

  private async generateViaChat(
    client: OpenAI,
    params: ImageGenerateParams,
    model: string,
  ): Promise<GeneratedImage> {
    const content: any[] = [{ type: "text", text: params.prompt }];
    for (const url of params.inputImages ?? []) {
      const { data, mimeType } = await fetchAsBase64(this.name, url);
      content.push({
        type: "image_url",
        image_url: { url: `data:${mimeType};base64,${data}` },
      });
    }
    const response = await client.chat.completions.create({
      model,
      messages: [{ role: "user", content }],
    });
    const text = response.choices?.[0]?.message?.content ?? "";
    const match =
      typeof text === "string"
        ? text.match(/data:image\/[a-zA-Z]+;base64,[A-Za-z0-9+/=]+/)
        : null;
    if (!match) {
      throw new GenerationError(
        this.name,
        "no_output",
        "Gemini returned no embedded image",
      );
    }
    const dataUrl = match[0];
    const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const metadata = await sharp(Buffer.from(b64, "base64")).metadata();
    if (!metadata.width || !metadata.height) {
      throw new GenerationError(
        this.name,
        "no_output",
        "Image data without dimensions",
      );
    }
    return {
      url: dataUrl,
      mimeType: `image/${metadata.format ?? "jpeg"}`,
      width: metadata.width,
      height: metadata.height,
    };
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    const model = params.model.startsWith(MODEL_PREFIX)
      ? params.model.slice(MODEL_PREFIX.length)
      : this.allowCustomModels
        ? params.model
        : "";
    if (
      !this.allowCustomModels &&
      !this.models.some((candidate) => candidate.id === params.model)
    ) {
      throw new GenerationError(
        this.name,
        "model_not_found",
        `Unknown OpenAI image model: ${params.model}`,
      );
    }

    const clientForModel = this.clientFor(model);

    // gemini-3.1-flash-image does NOT expose the Images API on this relay
    // ("Images API is not supported for this platform") — it generates via
    // chat completions and returns the picture as a markdown data-URL.
    if (model === "gemini-3.1-flash-image") {
      try {
        return await this.generateViaChat(clientForModel, params, model);
      } catch (err) {
        // 中转站的 gemini 账号池会整池打空（403 All available accounts exhausted）。
        // 这不是我们 key 的问题，但对用户来说就是"生不出图"。降级到同阵营的
        // gpt-image-2.5-flare 出一张，比直接抛错好；只在池子类错误上降级，
        // 参数错误（model_not_found 等）照旧原样抛出，别把配置问题藏起来。
        const message = String((err as Error)?.message ?? err);
        const poolExhausted =
          /accounts exhausted|quota|rate limit|403|429/i.test(message);
        if (!poolExhausted) throw err;
        this.warnOnce(
          `[openai-image] gemini-3.1-flash-image 池子不可用（${message.slice(0, 80)}），降级到 gpt-image-2.5-flare`,
        );
        return await this.generate({
          ...params,
          model: "openai-official/gpt-image-2.5-flare",
        });
      }
    }

    const size = imageSize(params);
    const quality =
      params.quality === "standard"
        ? "low"
        : params.quality === "ultra"
          ? "high"
          : "medium";

    try {
      const request = {
        model,
        prompt: params.prompt,
        // The installed SDK types predate GPT Image 2's flexible size support.
        size: size as "1024x1024",
        quality: quality as "low" | "medium" | "high",
        output_format: "png" as const,
        n: 1,
      };
      const response = params.inputImages?.length
        ? await clientForModel.images.edit({
            ...request,
            ...(params.mask
              ? { mask: await dataUrlToMaskFile(params.mask) }
              : {}),
            image: await Promise.all(
              params.inputImages.map(async (url, index) => {
                const { data, mimeType } = await fetchAsBase64(this.name, url);
                const extension =
                  mimeType === "image/webp"
                    ? "webp"
                    : mimeType === "image/jpeg"
                      ? "jpg"
                      : "png";
                return toFile(
                  Buffer.from(data, "base64"),
                  `reference-${index}.${extension}`,
                  { type: mimeType },
                );
              }),
            ),
          })
        : await clientForModel.images.generate(request);
      const base64 = response.data?.[0]?.b64_json;
      if (!base64) {
        throw new GenerationError(
          this.name,
          "no_output",
          "OpenAI returned no image data",
        );
      }
      const metadata = await sharp(Buffer.from(base64, "base64")).metadata();
      if (!metadata.width || !metadata.height) {
        throw new GenerationError(
          this.name,
          "no_output",
          "OpenAI returned image data without dimensions",
        );
      }
      return {
        url: `data:image/png;base64,${base64}`,
        mimeType: "image/png",
        width: metadata.width,
        height: metadata.height,
      };
    } catch (error) {
      if (error instanceof GenerationError) throw error;
      const raw =
        error instanceof Error ? error.message : "Unknown OpenAI error";
      const isSafety =
        /safety system|rejected by the safety|content policy/i.test(raw);
      throw new GenerationError(
        "openai",
        isSafety ? "safety_filter" : "api_error",
        isSafety
          ? `内容被安全策略拦截：这幅画面触发了平台安全规则（常见于真实角色名、品牌冲突或暴力场面），换一种原创/更含蓄的描述再试。(${raw.slice(0, 160)})`
          : raw,
      );
    }
  }
}
