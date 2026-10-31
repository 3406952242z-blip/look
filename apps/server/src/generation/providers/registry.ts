import type {
  ImageProvider,
  ModelInfo,
  VideoModelInfo,
  VideoProvider,
} from "../types.js";
import { GenerationError } from "../utils.js";

const imageProviders = new Map<string, ImageProvider>();
const videoProviders = new Map<string, VideoProvider>();

export function registerImageProvider(provider: ImageProvider): void {
  imageProviders.set(provider.name, provider);
}

export function registerVideoProvider(provider: VideoProvider): void {
  videoProviders.set(provider.name, provider);
}

export function getImageProvider(name: string): ImageProvider {
  const provider = imageProviders.get(name);
  if (!provider) {
    throw new GenerationError(
      name,
      "provider_not_found",
      `No image provider registered: ${name}`,
    );
  }
  return provider;
}

export function getVideoProvider(name: string): VideoProvider {
  const provider = videoProviders.get(name);
  if (!provider) {
    throw new GenerationError(
      name,
      "provider_not_found",
      `No video provider registered: ${name}`,
    );
  }
  return provider;
}

/** Model info enriched with its owning provider name. */
export interface AvailableModel extends ModelInfo {
  provider: string;
}

export interface AvailableVideoModel extends VideoModelInfo {
  provider: string;
}

/** Returns all image models from all registered providers. */
export function getAvailableImageModels(): AvailableModel[] {
  return [...imageProviders.values()].flatMap((p) =>
    p.models.map((m) => ({ ...m, provider: p.name })),
  );
}

/**
 * Returns the first image model id from any registered provider — the
 * default when a request carries no model, so self-use deployments with a
 * single configured provider (e.g. one OpenAI-compatible key) don't fail on
 * an upstream default model belonging to an unconfigured provider.
 */
export function firstAvailableImageModelId(): string | null {
  for (const provider of imageProviders.values()) {
    const model = provider.models[0];
    if (model) return model.id;
  }
  return null;
}

/**
 * The deployment's preferred image model. IMAGE_DEFAULT_MODEL lets the default move
 * (e.g. to a faster model) without touching code; otherwise the first registered wins.
 */
export function getDefaultImageModelId(): string | null {
  const preferred = process.env.IMAGE_DEFAULT_MODEL?.trim();
  if (preferred) {
    const exists = getAvailableImageModels().some(
      (model) => model.id === preferred,
    );
    if (exists) return preferred;
  }
  return firstAvailableImageModelId();
}

/** Returns all video models from all registered providers. */
export function getAvailableVideoModels(): AvailableVideoModel[] {
  return [...videoProviders.values()].flatMap((p) =>
    p.models.map((m) => ({ ...m, provider: p.name })),
  );
}

/** Resolves the provider name that handles a given image model ID. */
export function resolveImageProviderName(modelId: string): string {
  for (const provider of imageProviders.values()) {
    if (provider.models.some((m) => m.id === modelId)) {
      return provider.name;
    }
  }
  throw new GenerationError(
    "unknown",
    "model_not_found",
    `No provider registered for image model: ${modelId}`,
  );
}

/** Resolves the provider name that handles a given video model ID. */
export function resolveVideoProviderName(modelId: string): string {
  for (const provider of videoProviders.values()) {
    if (provider.models.some((m) => m.id === modelId)) {
      return provider.name;
    }
  }
  throw new GenerationError(
    "unknown",
    "model_not_found",
    `No provider registered for video model: ${modelId}`,
  );
}

export function clearProviders(): void {
  imageProviders.clear();
  videoProviders.clear();
}
