import { OpenAIImageProvider } from "./providers/openai-image.js";
import { getImageProvider } from "./providers/registry.js";
import type { GeneratedImage, ImageGenerateParams } from "./types.js";
import { GenerationError } from "./utils.js";

/**
 * Transient upstream failures worth retrying: relay providers (e.g. quya's
 * OpenAI-compatible images endpoint) intermittently return 5xx or a valid
 * HTTP response with no image payload. Auth/config/model errors are NOT
 * retried — they won't fix themselves.
 */
function isTransientError(error: unknown): boolean {
  if (error instanceof GenerationError && isPermanentCode(error.code)) {
    return false;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /no image data|ECONNRESET|ETIMEDOUT|fetch failed|timed out|429|\b5[0-9][0-9]\b/i.test(
    msg,
  );
}

function isPermanentCode(code: string): boolean {
  return [
    "invalid_request",
    "model_not_found",
    "unauthorized",
    "forbidden",
  ].includes(code);
}

export interface ImageProviderOverride {
  apiKey?: string;
  baseURL?: string;
}

/**
 * Per-user API override (BYO key): when the caller supplies their own
 * credentials, bypass the globally-registered provider and hit their
 * endpoint directly. Retry behavior is identical.
 */
export async function generateImage(
  providerName: string,
  params: ImageGenerateParams,
  override?: ImageProviderOverride,
): Promise<GeneratedImage> {
  const provider = override?.apiKey
    ? new OpenAIImageProvider(override.apiKey, override.baseURL, true)
    : getImageProvider(providerName);
  const attempts = 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await provider.generate(params);
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !isTransientError(error)) {
        throw error;
      }
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(
        `[image-generation] attempt ${attempt}/${attempts} failed (${msg.slice(0, 120)}); retrying…`,
      );
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastError;
}
