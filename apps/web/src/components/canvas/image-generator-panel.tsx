"use client";

import { ImageUp, Lock, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useLocale } from "@/lib/i18n";
import { useGenerationErrorHandler } from "../../hooks/use-generation-error-handler";
import {
  createExcalidrawImageElement,
  fetchAsDataURL,
} from "../../lib/canvas-elements";
import {
  type ImageGeneratorData,
  resizeImageGeneratorElement,
  updateImageGeneratorElement,
} from "../../lib/canvas-image-generator";
import type { ImageModelInfo } from "../../lib/server-api";
import {
  fetchImageModels,
  fetchJob,
  imageResultFromJob,
  recoverImageJobMedia,
  submitImageJob,
  waitImageJob,
} from "../../lib/server-api";

type ImageGeneratorPanelProps = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: ImageGeneratorData;
  excalidrawApi: any;
  accessToken: string;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  onClose: () => void;
};

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;
const QUALITIES = [
  { value: "standard", label: "1K" },
  { value: "hd", label: "2K" },
  { value: "ultra", label: "4K" },
] as const;

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

/** 幂等键：一次用户操作一个值。带时间前缀方便在日志里对上号。 */
function newOperationId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${generateId()}`;
  return `gen-${Date.now().toString(36)}-${rand}`;
}

export function ImageGeneratorPanel({
  elementId,
  elementBounds,
  data,
  excalidrawApi,
  accessToken,
  canvasScrollZoom,
  onClose,
}: ImageGeneratorPanelProps) {
  const { t } = useLocale();
  const [prompt, setPrompt] = useState(data.prompt);
  const [model, setModel] = useState(data.model);
  const [aspectRatio, setAspectRatio] = useState(data.aspectRatio);
  const [quality, setQuality] = useState(data.quality);
  const [loading, setLoading] = useState(data.status === "generating");
  const [error, setError] = useState<string | null>(data.errorMessage ?? null);
  // 提交请求没拿到回执（可能已经建单）。这种时候「重试」必须找回原作业，
  // 而不是真的再生成一张——那会重复扣费。
  const [submitUncertain, setSubmitUncertain] = useState(
    data.submissionUnknown === true,
  );
  // 幂等键跟着这次操作走：重试提交复用，重新生成换新值。
  const operationIdRef = useRef<string | undefined>(data.clientOperationId);
  const [models, setModels] = useState<ImageModelInfo[]>([]);
  // 服务端说它默认用哪个，就用哪个——客户端不猜
  const [serverDefaultModel, setServerDefaultModel] = useState<string | null>(
    null,
  );
  // 用户本次是否亲手选过模型（选过就尊重，不再回落到默认）
  const userPickedModelRef = useRef(false);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showRatioDropdown, setShowRatioDropdown] = useState(false);
  const [showQualityDropdown, setShowQualityDropdown] = useState(false);
  const [refImages, setRefImages] = useState<
    Array<{ id: string; dataUrl: string; file: File }>
  >([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const { handleGenerationError } = useGenerationErrorHandler();
  // AbortController for in-flight generation requests so we can cancel on unmount
  const abortRef = useRef<AbortController | null>(null);

  // Fetch available models with error logging
  useEffect(() => {
    let cancelled = false;
    fetchImageModels()
      .then((r) => {
        if (!cancelled) {
          setModels(r.models);
          setServerDefaultModel(r.defaultModel ?? null);
        }
      })
      .catch((err) => {
        console.warn("[image-gen] Failed to fetch models:", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Close dropdowns when clicking outside the panel
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setShowModelDropdown(false);
        setShowRatioDropdown(false);
        setShowQualityDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cancel in-flight generation on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, [prompt]);

  // Calculate panel screen position from canvas coordinates
  const { scrollX, scrollY, zoom } = canvasScrollZoom;
  const screenX = (elementBounds.x + scrollX) * zoom;
  const screenY = (elementBounds.y + elementBounds.height + scrollY) * zoom + 8;

  const currentModel = models.find((m) => m.id === model);

  const handleAspectRatioChange = useCallback(
    (ratio: string) => {
      setAspectRatio(ratio);
      setShowRatioDropdown(false);
      resizeImageGeneratorElement(excalidrawApi, elementId, ratio);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        aspectRatio: ratio,
      });
    },
    [excalidrawApi, elementId],
  );

  const handleQualityChange = useCallback(
    (q: string) => {
      setQuality(q);
      setShowQualityDropdown(false);
      updateImageGeneratorElement(excalidrawApi, elementId, { quality: q });
    },
    [excalidrawApi, elementId],
  );

  const handleModelChange = useCallback(
    // byUser=true 表示用户亲手选的，之后不再被服务端默认覆盖
    (m: string, byUser = false) => {
      if (byUser) userPickedModelRef.current = true;
      setModel(m);
      setShowModelDropdown(false);
      updateImageGeneratorElement(excalidrawApi, elementId, { model: m });
    },
    [excalidrawApi, elementId],
  );

  // 模型归属部署，不归属这张画布。
  //
  // 元素里存着的 model 可能来自上一台机器、上一份配置（例如 gpt-image-2），
  // 在本机根本没有可用 key，点了必然 401。所以：只要用户这一次没有亲手在
  // 下拉里选过，就一律回到服务端默认模型。
  useEffect(() => {
    if (models.length === 0) return;
    if (userPickedModelRef.current) return;
    if (serverDefaultModel && serverDefaultModel !== model) {
      handleModelChange(serverDefaultModel);
      return;
    }
    if (!models.some((m) => m.id === model)) {
      handleModelChange(
        serverDefaultModel ??
          models.find((m) => m.accessible !== false)?.id ??
          models[0]!.id,
      );
    }
  }, [models, model, handleModelChange, serverDefaultModel]);

  /** 把作业结果落成画布上的真图片（占位元素就地替换）。 */
  const applyResult = useCallback(
    async (result: { url: string; mimeType: string }) => {
      const dataURL = await fetchAsDataURL(result.url);
      const fileId = generateId();
      excalidrawApi.addFiles([
        {
          id: fileId,
          dataURL,
          mimeType: result.mimeType,
          created: Date.now(),
        },
      ]);

      const imageElement = createExcalidrawImageElement({
        fileId,
        x: elementBounds.x,
        y: elementBounds.y,
        width: elementBounds.width,
        height: elementBounds.height,
        title: (prompt || "").trim().slice(0, 60),
      });

      const elements = excalidrawApi.getSceneElements().map((el: any) => {
        if (el.id === elementId) return { ...el, isDeleted: true };
        return el;
      });
      excalidrawApi.updateScene({
        elements: [...elements, imageElement],
        captureUpdate: "IMMEDIATELY",
      });
    },
    [excalidrawApi, elementId, elementBounds, prompt],
  );

  /**
   * mode = "fresh"：用户要一张新的，换新幂等键。
   * mode = "replay"：上一轮没拿到回执，用同一个幂等键重发——服务端会把原作业
   *                   交回来，不会重复生成，也不会重复扣费。
   */
  const handleGenerate = useCallback(
    async (mode: "fresh" | "replay" = "fresh") => {
      if (!prompt.trim() || loading) return;

      // Cancel any previous in-flight request
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setSubmitUncertain(false);

      const clientOperationId =
        mode === "replay" && operationIdRef.current
          ? operationIdRef.current
          : newOperationId();
      operationIdRef.current = clientOperationId;

      // 先提交作业：作业在服务端排队，jobId 写进占位元素。
      // 这样即使这次生成途中刷新页面，重进画布也能认领回同一个作业，
      // 而不是留一个永远「生成中」的占位块。
      let jobId: string;
      try {
        jobId = await submitImageJob(accessTokenRef.current, {
          prompt: prompt.trim(),
          ...(model ? { model } : {}),
          ...(aspectRatio ? { aspectRatio } : {}),
          ...(quality ? { quality } : {}),
          clientOperationId,
        });
      } catch (err) {
        console.error("[image-gen] submit error:", err);
        handleGenerationError(err);
        setLoading(false);
        // 提交失败不等于作业没建。保留幂等键，让「重新获取结果」用同一个键
        // 去把可能已经存在的作业找回来。
        setSubmitUncertain(true);
        updateImageGeneratorElement(excalidrawApi, elementId, {
          status: "error",
          errorMessage: "提交没拿到回执",
          submissionUnknown: true,
          clientOperationId,
        });
        return;
      }

      updateImageGeneratorElement(excalidrawApi, elementId, {
        status: "generating",
        prompt: prompt.trim(),
        ...(model ? { model } : {}),
        aspectRatio,
        quality,
        jobId,
        startedAt: Date.now(),
        clientOperationId,
        submissionUnknown: false,
      });

      try {
        const result = await waitImageJob(accessTokenRef.current, jobId, {
          shouldStop: () => controller.signal.aborted,
        });

        // Check if this generation was cancelled while awaiting
        if (controller.signal.aborted) return;

        await applyResult(result);
        onClose();
      } catch (err) {
        // Ignore aborted requests (user cancelled or component unmounted)
        if (controller.signal.aborted) return;

        console.error("[image-gen] Generation error:", err);

        // 图已经生成好了、只是没存下来（存储/配额/网络）：
        // 先自动取回一次——这张图的钱已经付过，再让用户点「重新生成」等于重买一次。
        const saveFailed = /保存失败|save_failed/.test(
          err instanceof Error ? err.message : String(err),
        );
        if (saveFailed) {
          try {
            const { result } = await recoverImageJobMedia(
              accessTokenRef.current,
              jobId,
            );
            if (controller.signal.aborted) return;
            await applyResult(result);
            onClose();
            return;
          } catch (recoverErr) {
            console.error("[image-gen] recover media failed:", recoverErr);
          }
        }

        const handled = handleGenerationError(err);
        if (!handled) {
          setError(
            saveFailed
              ? "图生成好了但没存下来，自动取回也失败——画布上点一下可以再试。"
              : "图片生成失败，请重试或更换模型。",
          );
        }
        setLoading(false);
        setSubmitUncertain(false);
        updateImageGeneratorElement(excalidrawApi, elementId, {
          status: "error",
          errorMessage: "生成失败",
          submissionUnknown: false,
          ...(operationIdRef.current
            ? { clientOperationId: operationIdRef.current }
            : {}),
        });
      }
    },
    [
      prompt,
      loading,
      model,
      aspectRatio,
      quality,
      excalidrawApi,
      elementId,
      onClose,
      handleGenerationError,
      applyResult,
    ],
  );

  // 打开画布时，如果这个占位元素还挂在「生成中」，说明上次没跑完。
  // 先问服务端真实状态：成了就补落图，还在跑就接着等，真死了才判失败。
  // 以前这里按「躺了 15 分钟」直接判死——图其实已经出了，也被当成失败丢掉。
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current) return;
    const el = excalidrawApi
      .getSceneElements()
      .find((e: any) => e.id === elementId) as any;
    const data = el?.customData as
      | { status?: string; jobId?: string; startedAt?: number }
      | undefined;
    if (!data || data.status !== "generating") return;
    resumedRef.current = true;

    if (!data.jobId) {
      // 连作业编号都没有，无从查起：不能假装还在跑，也不能假装失败，
      // 交给用户点「重新获取结果」用同一个幂等键把它找回来。
      setError("上次生成没拿到作业编号");
      setSubmitUncertain(true);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        status: "error",
        errorMessage: "上次生成没拿到作业编号",
        submissionUnknown: true,
      });
      return;
    }

    setLoading(true);
    const jobId = data.jobId as string;
    void (async () => {
      try {
        // 先问一次真实状态。图已经出来了却还显示「生成中」，是这里以前最大的谎。
        const { job } = await fetchJob(accessTokenRef.current, jobId);
        if (job.status === "succeeded") {
          await applyResult(imageResultFromJob(job));
          onClose();
          return;
        }
        if (
          job.status === "failed" ||
          job.status === "dead_letter" ||
          job.status === "canceled"
        ) {
          setLoading(false);
          setError(job.error_message || "上次生成没有成功");
          updateImageGeneratorElement(excalidrawApi, elementId, {
            status: "error",
            errorMessage: "上次生成没有成功",
            submissionUnknown: false,
          });
          return;
        }
        const result = await waitImageJob(accessTokenRef.current, jobId);
        await applyResult(result);
        onClose();
      } catch (err) {
        console.error("[image-gen] resume error:", err);
        setLoading(false);
        setError("没查到上次生成的结果");
        updateImageGeneratorElement(excalidrawApi, elementId, {
          status: "error",
          errorMessage: "没查到上次生成的结果",
          submissionUnknown: true,
        });
      }
    })();
  }, [excalidrawApi, elementId, applyResult, onClose]);

  return createPortal(
    <div
      ref={panelRef}
      style={{ left: screenX, top: screenY }}
      className="fixed z-[100] w-[450px] rounded-xl border-[0.5px] border-border bg-card/95 p-2 shadow-card backdrop-blur-lg"
      onKeyDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Prompt textarea */}
      <textarea
        ref={textareaRef}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void handleGenerate();
          }
        }}
        placeholder={t("今天我们要创作什么")}
        disabled={loading}
        style={{ scrollbarWidth: "none" }}
        className="min-h-[74px] max-h-[140px] w-full resize-none border-none bg-transparent p-1 text-[14px] leading-[18px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-scrollbar]:hidden"
      />

      {error && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          <span className="flex-1">
            {error}
            {submitUncertain && (
              <span className="mt-0.5 block text-[11px] opacity-80">
                重试会先找回原作业，不会重复扣费。
              </span>
            )}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void handleGenerate(submitUncertain ? "replay" : "fresh")
            }
            className="shrink-0 rounded-md border-[0.5px] border-destructive/40 px-2 py-0.5 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
          >
            {submitUncertain ? "重新获取结果" : "重试"}
          </button>
        </div>
      )}

      {/* Bottom toolbar */}
      <div className="mt-1 flex items-center justify-between">
        {/* Left: model + ref image */}
        <div className="flex items-center">
          {/* Model selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowModelDropdown((v) => !v)}
              className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              {currentModel?.iconUrl && (
                <img
                  src={currentModel.iconUrl}
                  alt=""
                  className="h-3.5 w-3.5 rounded-full"
                />
              )}
              <span className="text-foreground">
                {currentModel?.displayName ??
                  model?.split("/").pop() ??
                  t("默认模型")}
              </span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showModelDropdown && (
              <div className="absolute bottom-full left-0 z-50 mb-1 max-h-[280px] w-[260px] overflow-y-auto rounded-xl border-[0.5px] border-border bg-card py-1 shadow-card">
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModelChange(m.id, true)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted ${m.id === model ? "bg-muted" : ""} ${m.accessible === false ? "opacity-60" : ""}`}
                  >
                    {m.iconUrl && (
                      <img
                        src={m.iconUrl}
                        alt=""
                        className="h-3.5 w-3.5 rounded-full"
                      />
                    )}
                    <span className="flex-1 text-foreground">
                      {m.displayName}
                      {m.accessible === false && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                          <Lock className="h-2.5 w-2.5" />
                          {m.reason === "key_invalid"
                            ? t("key 失效")
                            : m.reason === "no_key"
                              ? t("没配 key")
                              : m.reason === "unreachable"
                                ? t("连不上")
                                : t("当前档位不可用")}
                        </span>
                      )}
                    </span>
                    {typeof m.creditCost === "number" && (
                      <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-muted-foreground">
                        <Zap className="h-2.5 w-2.5" />
                        {m.creditCost}
                      </span>
                    )}
                    {m.id === model && (
                      <svg
                        aria-hidden="true"
                        className="h-3 w-3 text-foreground"
                        viewBox="0 0 14 14"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M12.08 3.087a.583.583 0 0 1 0 .825L5.661 10.33a.583.583 0 0 1-.824 0L1.92 7.412a.583.583 0 0 1 .825-.825L5.25 9.092l6.004-6.005a.583.583 0 0 1 .825 0"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Reference image upload */}
          <input
            ref={refInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = e.target.files;
              if (!files) return;
              for (const file of Array.from(files)) {
                const reader = new FileReader();
                reader.onload = () => {
                  setRefImages((prev) => [
                    ...prev,
                    {
                      id: generateId(),
                      dataUrl: reader.result as string,
                      file,
                    },
                  ]);
                };
                reader.readAsDataURL(file);
              }
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => refInputRef.current?.click()}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-muted ${
              refImages.length > 0
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            title="Add reference image"
          >
            <ImageUp className="h-3.5 w-3.5" />
          </button>
          {/* Ref image thumbnails */}
          {refImages.length > 0 && (
            <div className="flex items-center gap-1 ml-1">
              {refImages.map((img) => (
                <div key={img.id} className="relative group">
                  <img
                    src={img.dataUrl}
                    alt="ref"
                    className="h-7 w-7 rounded object-cover border border-border"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRefImages((prev) =>
                        prev.filter((r) => r.id !== img.id),
                      )
                    }
                    className="absolute -top-1 -right-1 flex [@media(hover:hover)]:hidden [@media(hover:hover)]:group-hover:flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs"
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: quality + ratio + generate */}
        <div className="flex items-center gap-1">
          {/* Quality (1K/2K/4K) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowQualityDropdown((v) => !v)}
              className="flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              <span className="text-foreground">
                {QUALITIES.find((q) => q.value === quality)?.label ?? "2K"}
              </span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showQualityDropdown && (
              <div className="absolute bottom-full right-0 z-50 mb-1 rounded-lg border-[0.5px] border-border bg-card py-1 shadow-card">
                {QUALITIES.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    onClick={() => handleQualityChange(q.value)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs transition-colors hover:bg-muted ${q.value === quality ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Aspect ratio */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowRatioDropdown((v) => !v)}
              className="flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              <span className="text-foreground">{aspectRatio}</span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showRatioDropdown && (
              <div className="absolute bottom-full right-0 z-50 mb-1 rounded-lg border-[0.5px] border-border bg-card py-1 shadow-card">
                {ASPECT_RATIOS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleAspectRatioChange(r)}
                    className={`flex w-full items-center px-3 py-1.5 text-xs transition-colors hover:bg-muted ${r === aspectRatio ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Generate button */}
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!prompt.trim() || loading}
            className="flex h-8 min-w-12 items-center justify-center gap-1 rounded-full bg-primary p-2 text-primary-foreground transition-colors hover:bg-primary/80 hover:accent-glow disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
          >
            {loading ? (
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-white/30 border-t-white" />
            ) : (
              <svg
                aria-hidden="true"
                className="h-3.5 w-[9.3px] shrink-0"
                viewBox="0 0 8 10"
                fill="currentColor"
              >
                <path d="M6.9 4.36H5.385V.76c0-.84-.447-1.01-.991-.38L4 .835.677 4.685c-.457.525-.265.955.422.955h1.517v3.6c0 .84.446 1.01.991.38L4 9.165l3.323-3.85c.456-.525.265-.955-.422-.955" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
