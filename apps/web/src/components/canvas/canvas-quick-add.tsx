"use client";

import { ImagePlus, Layers, Loader2, Type, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { TemplatePicker } from "./canvas-templates";

import { insertImageOnCanvas, measureImage } from "@/lib/canvas-elements";
import {
  collectReferenceImages,
  insertGeneratingPlaceholder,
  removeGeneratingPlaceholder,
  resolveSourceIds,
} from "@/lib/canvas-generation";
import { useLocale } from "@/lib/i18n";
import { submitImageJob, waitImageJob } from "@/lib/server-api";
import { randomId } from "../../lib/random-id";

interface QuickAddStatus {
  kind: "busy" | "ok" | "error";
  text: string;
}

/** 上游真正会映射到尺寸的比例；其余值会静默落到 1024*1024。 */
const ASPECT_OPTIONS = ["1:1", "16:9", "9:16"] as const;

/** 带参考图时用的模型：qwen-image-3.0 系列不吃图，2.1-pro 吃。 */
const REFERENCE_MODEL = "qwen-image-2.1-pro";

/** 幂等键：一次用户意图一个值；同提示词 5 秒内重按回车复用同一个。 */
function newOperationId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : randomId();
  return `gen-${Date.now().toString(36)}-${rand}`;
}

interface CanvasQuickAddProps {
  accessToken: string;
  /** Excalidraw viewport coords (screen space) of the double-click */
  viewport: { x: number; y: number };
  excalidrawApi: any;
  onClose: () => void;
  /**
   * Status sink owned by the editor layer — the menu unmounts on close, so
   * progress/error feedback must live outside of it.
   */
  onStatus?: (status: QuickAddStatus | null) => void;
  /**
   * Selection captured BEFORE the double-click (Excalidraw deselects on
   * empty-canvas pointerdown, so the live selection is already empty by the
   * time the menu opens). Used as the lineage source of generated images.
   */
  lastSelectedIds?: string[];
  /** Called after a successful generation so the snapshot is consumed once. */
  onConsumeSelection?: () => void;
}

/**
 * TapNow-style "double-click to add" menu: appears at the pointer on an
 * empty-canvas double click. Quick AI image generation from a prompt,
 * plus text / upload shortcuts — all landing at the clicked spot.
 */
export function CanvasQuickAdd({
  accessToken,
  viewport,
  excalidrawApi,
  onClose,
  onStatus,
  lastSelectedIds,
  onConsumeSelection,
}: CanvasQuickAddProps) {
  const { t } = useLocale();
  // Snapshot at mount: Excalidraw already deselected by the time this menu
  // opens (empty-canvas pointerdown clears the selection), so the lineage
  // source must be captured from the selection that existed right before.
  const sourceIdsRef = useRef<string[]>(lastSelectedIds ?? []);
  const autoFocusRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // 面板一打开就把光标放进输入框：这是快捷添加的唯一入口
    autoFocusRef.current?.focus();
  }, []);

  // 面板一打开就该能打字：原来的 autoFocus 属性会抢焦点，改成显式聚焦，意图一样但可读
  const [prompt, setPrompt] = useState("");
  // 画布上没法选比例 = 用户每次只能拿到 1:1。给三个上游真正支持的比例，
  // 多了会掉进 provider 的 SIZE_MAP 兜底（1024*1024），选了个寂寞。
  const [aspect, setAspect] = useState<string>("1:1");
  const [view, setView] = useState<"main" | "templates">("main");
  const [busy, setBusy] = useState<"generate" | "upload" | null>(null);
  // 上一笔提交的幂等键：同提示词连按回车不再生成第二张、不再扣第二次钱
  const lastSubmitRef = useRef<{
    prompt: string;
    key: string;
    at: number;
  } | null>(null);
  const [status, setStatus] = useState<{
    kind: "busy" | "ok" | "error";
    text: string;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Close on outside click / Escape
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const sceneCoords = (() => {
    try {
      // excalidrawAPI has no viewportToSceneCoords — convert manually
      const app = excalidrawApi.getAppState();
      const zoom = app?.zoom?.value ?? 1;
      return {
        x: (viewport.x - (app?.offsetLeft ?? 0)) / zoom - (app?.scrollX ?? 0),
        y: (viewport.y - (app?.offsetTop ?? 0)) / zoom - (app?.scrollY ?? 0),
      };
    } catch {
      return { x: 0, y: 0 };
    }
  })();

  const report = (status: QuickAddStatus | null) => {
    setStatus(status);
    onStatus?.(status);
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    setBusy("generate");
    onClose();
    // 先看这次生成是以哪张图为依据：点之前选中的 + 现在选中的，取并集
    const selectedIds = resolveSourceIds(excalidrawApi, sourceIdsRef.current);
    const references = collectReferenceImages(excalidrawApi, selectedIds);
    const baseText = references.length
      ? t("正在按选中的图重画…")
      : t("正在生成图片…");

    // 先把作业提交到服务端拿到 jobId，再把 jobId 写进占位框。
    // 顺序很重要：先落占位框再提交的话，提交失败就留一个空壳；
    // 而且没有 jobId 的占位框，刷新后无法认领，只能被清理。
    //
    // 幂等键：回车连按两次、双击两下、网络重试，都是同一个意图——复用同一个键，
    // 服务端只会建一个作业、扣一次费。5 秒内同提示词视为同一次操作。
    const now = Date.now();
    const previous = lastSubmitRef.current;
    const clientOperationId =
      previous && previous.prompt === trimmed && now - previous.at < 5_000
        ? previous.key
        : newOperationId();
    lastSubmitRef.current = {
      prompt: trimmed,
      key: clientOperationId,
      at: now,
    };

    let jobId: string;
    try {
      jobId = await submitImageJob(accessToken, {
        prompt: trimmed,
        aspectRatio: aspect,
        clientOperationId,
        // 有参考图就必须挑一个真的能读图的模型：默认的 qwen-image-3.0 系列
        // 是纯文本出图，带参考图会被拒（以前是悄悄丢掉参考图，出的图跟选中的图无关）。
        ...(references.length
          ? { inputImages: references, model: REFERENCE_MODEL }
          : {}),
      });
    } catch (err) {
      console.warn("[quick-add] submit failed:", err);
      const reason =
        err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message || "")
          : "";
      report({
        kind: "error",
        text: reason ? `${t("生成失败")}：${reason}` : t("生成失败，请重试"),
      });
      setBusy(null);
      window.setTimeout(() => onStatus?.(null), 6000);
      return;
    }

    // 占位框直接落在双击的位置：进度要发生在画布上，而不是只有右下角一行字
    const placeholder = insertGeneratingPlaceholder(
      excalidrawApi,
      sceneCoords,
      baseText,
      {
        jobId,
        clientOperationId,
        prompt: trimmed,
        aspectRatio: aspect,
        // 带参考图的重放会丢图，出来的不是同一张，所以只允许纯提示词的重放
        canReplay: references.length === 0,
        ...(references.length ? { model: REFERENCE_MODEL } : {}),
      },
    );
    report({ kind: "busy", text: baseText });
    // 上游生图要 30-40 秒，中间不给任何反馈时用户只会看到「卡死了」。
    // 每秒把已耗时写进状态条，让人知道它还在动。
    const startedAt = Date.now();
    const ticker = window.setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      report({ kind: "busy", text: `${baseText} ${secs}s` });
    }, 1000);
    try {
      const result = await waitImageJob(accessToken, jobId);
      removeGeneratingPlaceholder(excalidrawApi, placeholder);
      await insertImageOnCanvas(
        excalidrawApi,
        {
          type: "image",
          url: result.url,
          mimeType: result.mimeType ?? "image/png",
          width: result.width ?? 1024,
          height: result.height ?? 1024,
          placement: {
            x: sceneCoords.x,
            y: sceneCoords.y,
            width: 600,
            height: 600,
          },
        },
        selectedIds,
      );
      setPrompt("");
      report({ kind: "ok", text: t("图片已添加到画布") });
      onConsumeSelection?.();
      window.setTimeout(() => onStatus?.(null), 2000);
    } catch (err) {
      console.warn("[quick-add] generate failed:", err);
      // 失败也要把占位框清掉，否则画布上会永远留一个空框
      removeGeneratingPlaceholder(excalidrawApi, placeholder);
      // 把服务端的真实原因带出来（超时 / 额度 / 模型不可用），
      // 只回一句「生成失败」等于把排查成本全丢给用户。
      const reason =
        err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message || "")
          : "";
      report({
        kind: "error",
        text: reason ? `${t("生成失败")}：${reason}` : t("生成失败，请重试"),
      });
      // 失败不清空输入框：用户按一次回车就能重试，而不是重新打一遍提示词
      window.setTimeout(() => onStatus?.(null), 6000);
    } finally {
      window.clearInterval(ticker);
      setBusy(null);
    }
  };

  const handleAddText = () => {
    try {
      const text = prompt.trim() || "双击编辑文字";
      const fontSize = 20;
      const isCJK = /[一-龥]/.test(text);
      const charW = isCJK ? fontSize : fontSize * 0.6;
      excalidrawApi.updateScene({
        elements: [
          ...excalidrawApi.getSceneElements(),
          {
            id: randomId(),
            type: "text",
            x: sceneCoords.x,
            y: sceneCoords.y,
            width: Math.max(charW * text.length, fontSize),
            height: fontSize * 1.25,
            text,
            originalText: text,
            fontSize,
            fontFamily: 1,
            textAlign: "left",
            verticalAlign: "top",
            containerId: null,
            strokeColor: "#1e1e1e",
            backgroundColor: "transparent",
            fillStyle: "solid",
            strokeWidth: 1,
            roughness: 0,
            angle: 0,
            opacity: 100,
            groupIds: [],
            frameId: null,
            roundness: null,
            seed: Math.floor(Math.random() * 2 ** 31),
            version: 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
            isDeleted: false,
            boundElements: null,
            updated: Date.now,
            link: null,
            locked: false,
            lineHeight: 1.25,
          },
        ],
        commitToHistory: true,
      });
    } catch (err) {
      console.warn("[quick-add] add text failed:", err);
    }
    onClose();
  };

  const handleUploadFile = async (file: File) => {
    setBusy("upload");
    onClose();
    try {
      const dataURL = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const fileId = randomId();
      excalidrawApi.addFiles([
        { id: fileId, dataURL, mimeType: file.type, created: Date.now() },
      ]);
      const measured = await measureImage(dataURL);
      const trueW = measured?.width ?? 600;
      const trueH = measured?.height ?? 400;
      const maxSize = 600;
      const ratio = Math.min(maxSize / trueW, maxSize / trueH, 1);
      const width = Math.round(trueW * ratio);
      const height = Math.round(trueH * ratio);
      excalidrawApi.updateScene({
        elements: [
          ...excalidrawApi.getSceneElements(),
          {
            id: randomId(),
            type: "image",
            x: sceneCoords.x,
            y: sceneCoords.y,
            width,
            height,
            fileId,
            status: "saved",
            angle: 0,
            strokeColor: "transparent",
            backgroundColor: "transparent",
            fillStyle: "solid",
            strokeWidth: 1,
            roughness: 0,
            opacity: 100,
            groupIds: [],
            frameId: null,
            roundness: null,
            seed: Math.floor(Math.random() * 2 ** 31),
            version: 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
            isDeleted: false,
            boundElements: null,
            updated: Date.now,
            link: null,
            locked: false,
            crop: null,
          },
        ],
        commitToHistory: true,
      });
      report({ kind: "ok", text: "图片已上传到画布" });
      window.setTimeout(() => onStatus?.(null), 2000);
    } catch (err) {
      console.warn("[quick-add] upload failed:", err);
      report({ kind: "error", text: "上传失败" });
      window.setTimeout(() => onStatus?.(null), 4000);
    } finally {
      setBusy(null);
    }
  };

  // Flip near viewport edges so the menu never overflows
  const menuW = 288;
  const menuH = 240;
  const left = Math.min(viewport.x, window.innerWidth - menuW - 12);
  const top = Math.min(viewport.y, window.innerHeight - menuH - 12);

  return (
    <>
      {status && (
        <div
          className="fixed z-[70] flex items-center gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-sm shadow-2xl"
          style={{ left, top }}
        >
          {status.kind === "busy" && (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
          <span
            className={
              status.kind === "error" ? "text-destructive" : "text-foreground"
            }
          >
            {status.text}
          </span>
        </div>
      )}

      {!status && (
        <div
          ref={containerRef}
          className="fixed z-[70] w-72 rounded-2xl border bg-popover/95 p-2 shadow-2xl backdrop-blur"
          style={{ left, top }}
        >
          {view === "templates" && (
            <button
              type="button"
              onClick={() => setView("main")}
              className="mb-1 flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {t("‹ 返回")}
            </button>
          )}
          <form
            className={view === "templates" ? "hidden" : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              handleGenerate();
            }}
          >
            <input
              ref={autoFocusRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("描述画面，回车快速生成图片…")}
              className="w-full rounded-xl bg-muted/60 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
            />
          </form>

          <div
            className={`mt-1.5 flex items-center gap-1 ${view === "templates" ? "hidden" : ""}`}
            role="group"
            aria-label={t("画布比例")}
          >
            {ASPECT_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setAspect(option)}
                aria-pressed={aspect === option}
                className={`flex-1 rounded-lg px-2 py-1 text-xs tabular-nums transition-colors ${
                  aspect === option
                    ? "bg-foreground text-background"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <div
            className={`mt-1 flex flex-col gap-0.5 ${view === "templates" ? "hidden" : ""}`}
          >
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!prompt.trim() || !!busy}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted disabled:opacity-40"
            >
              {busy === "generate" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImagePlus className="size-4" />
              )}
              {t("生成图片")}
            </button>
            <button
              type="button"
              onClick={handleAddText}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted"
            >
              <Type className="size-4" />
              {t("添加文字")}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!!busy}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted disabled:opacity-40"
            >
              {busy === "upload" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              {t("上传图片")}
            </button>
            <button
              type="button"
              onClick={() => setView("templates")}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted"
            >
              <Layers className="size-4" />
              {t("应用模板")}
              <span className="ml-auto text-xs text-muted-foreground">›</span>
            </button>
          </div>

          {view === "templates" && (
            <div className="mt-1.5 border-t pt-1">
              <TemplatePicker
                excalidrawApi={excalidrawApi}
                at={sceneCoords}
                onApplied={onClose}
              />
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleUploadFile(file);
            }}
          />
        </div>
      )}
    </>
  );
}
