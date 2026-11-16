"use client";

import type { ImageGenerationPreference } from "@loomic/shared";
import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "loomic:image-model-preference";

export type ImageModelPreference = ImageGenerationPreference;

/**
 * auto = 不指定模型，让服务端用它自己的默认模型。
 *
 * 以前这里钉死 "openai-official/gpt-image-2"：本地安装包只配了千问的 key，
 * 于是每个新用户点生成都必然 401「生成失败」。模型属于部署，不属于客户端。
 */
const defaultPreference: ImageModelPreference = {
  mode: "auto",
  models: [],
};

// Listeners for cross-component reactivity
const listeners = new Set<() => void>();
function emitChange() {
  for (const listener of listeners) listener();
}

// Cache parsed result — useSyncExternalStore requires stable references
let cachedRaw: string | null = null;
let cachedPreference: ImageModelPreference = defaultPreference;

function getSnapshot(): ImageModelPreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedPreference = raw
        ? normalizePreference(
            JSON.parse(raw) as Partial<ImageModelPreference> & {
              model?: string;
            },
          )
        : defaultPreference;
    }
    return cachedPreference;
  } catch {
    return defaultPreference;
  }
}

function getServerSnapshot(): ImageModelPreference {
  return defaultPreference;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function normalizePreference(
  preference?: Partial<ImageModelPreference> & { model?: string },
): ImageModelPreference {
  if (!preference) return defaultPreference;

  const models = Array.isArray(preference.models)
    ? preference.models.filter(
        (model): model is string =>
          typeof model === "string" && model.length > 0,
      )
    : typeof preference.model === "string" && preference.model.length > 0
      ? [preference.model]
      : defaultPreference.models;

  return {
    mode: preference.mode === "manual" ? "manual" : "auto",
    // 空数组是合法状态：auto 且没有手动指定，请求里就不带 model 字段
    models,
  };
}

export function useImageModelPreference() {
  const preference = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const setPreference = useCallback((next: ImageModelPreference) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    emitChange();
  }, []);

  const setMode = useCallback(
    (mode: "auto" | "manual") => {
      setPreference({ ...preference, mode });
    },
    [preference, setPreference],
  );

  const toggleModel = useCallback(
    (model: string) => {
      // Single-select: click a model to lock generation to it; click the
      // active one again to unlock back to auto (Agent picks per task).
      const isLocked =
        preference.mode === "manual" && preference.models.includes(model);

      if (isLocked) {
        setPreference({ mode: "auto", models: defaultPreference.models });
        return;
      }

      setPreference({
        mode: "manual",
        models: [model],
      });
    },
    [
      preference.mode,
      preference.models,
      defaultPreference.models,
      setPreference,
    ],
  );

  const activeImageGenerationPreference =
    preference.mode === "manual" && preference.models.length > 0
      ? preference
      : undefined;

  return {
    preference,
    setPreference,
    setMode,
    toggleModel,
    activeImageGenerationPreference,
  };
}
