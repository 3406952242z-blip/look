"use client";

import "@excalidraw/excalidraw/index.css";

import { CanvasPropertiesPanel } from "./canvas/canvas-properties-panel";
import { recoverPendingGenerations } from "@/lib/canvas-generation-recovery";
import { useLocale } from "@/lib/i18n";
import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { WebSocketHandle } from "../hooks/use-websocket";
import {
  autobackupLabel,
  createAutobackupState,
  markBackedUp,
  shouldBackup,
} from "../lib/canvas-autobackup";
import { type CanvasHistory, createHistory } from "../lib/canvas-history";
import { isVideoUrl } from "../lib/canvas-elements";
import { normalizeCanvasElements } from "../lib/canvas-normalize";
import { getServerBaseUrl } from "../lib/env";
import { saveCanvas, uploadThumbnail,
  publishCanvasVersion,
} from "../lib/server-api";
import { CanvasAIToolbar } from "./canvas-ai-toolbar";
import { CanvasToolMenu } from "./canvas-tool-menu";
import { CanvasLineOverlay } from "./canvas/canvas-line-overlay";
import { CanvasMinimap } from "./canvas/canvas-minimap";
import { CanvasQuickAdd } from "./canvas/canvas-quick-add";
import { CanvasSelectionBadge } from "./canvas/canvas-selection-badge";
import { VideoCanvasElement } from "./canvas/video-canvas-element";
import { ErrorBoundary } from "./error-boundary";

const Excalidraw = dynamic(
  () => import("@excalidraw/excalidraw").then((mod) => mod.Excalidraw),
  { ssr: false },
);

// Safari <16.4 does not support requestIdleCallback — provide a fallback
// that defers via setTimeout(cb, 1) to approximate idle scheduling.
const ric: typeof requestIdleCallback =
  typeof window !== "undefined" && window.requestIdleCallback
    ? window.requestIdleCallback.bind(window)
    : (cb: IdleRequestCallback) => setTimeout(cb, 1) as unknown as number;
const cic: typeof cancelIdleCallback =
  typeof window !== "undefined" && window.cancelIdleCallback
    ? window.cancelIdleCallback.bind(window)
    : clearTimeout;

// Memoize CanvasToolMenu to prevent re-renders when parent state changes
// (e.g. selection changes in the editor don't need to re-render the toolbar)
const MemoizedCanvasToolMenu = memo(CanvasToolMenu);

export type CanvasSelectedElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fileId?: string;
  dataUrl?: string;
  /** Supabase storage public URL -- prefer over dataUrl for message attachments */
  storageUrl?: string;
};

type CanvasEditorProps = {
  canvasId: string;
  projectId: string;
  accessToken: string;
  initialContent: {
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  };
  onApiReady?: (api: any) => void;
  ws?: WebSocketHandle;
  leftPanelOpen?: boolean;
  onSelectionChange?: (elements: CanvasSelectedElement[]) => void;
  /** 本地发生编辑（用于抑制"版本变化→整场景覆盖"把用户正在改的内容冲掉） */
  onLocalEdit?: () => void;
  /** 快照栈由 page 持有：底栏的撤销/重做按钮要读同一份，不能各建一个 */
  history?: CanvasHistory;
  /** 栈发生变化（入栈/撤销/重做）时通知 page 刷新按钮状态 */
  onHistoryChange?: () => void;
  /** page 侧写回快照时要置 true，否则这次 updateScene 会被当成新编辑再入栈 */
  applyingHistoryRef?: { current: boolean };
};

const SAVE_DEBOUNCE_MS = 1500;
const THUMBNAIL_DEBOUNCE_MS = 10_000;
const THUMBNAIL_MAX_SIZE = 400;

export function CanvasEditor({
  canvasId,
  projectId,
  accessToken,
  initialContent,
  onApiReady,
  ws,
  leftPanelOpen,
  onSelectionChange,
  onLocalEdit,
  history: historyProp,
  onHistoryChange,
  applyingHistoryRef: applyingHistoryRefProp,
}: CanvasEditorProps) {
  const { locale } = useLocale();
  const { resolvedTheme } = useTheme();
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbnailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  // 不要在渲染期更新这个 ref：路由从 /canvas?id=A 切到 ?id=B 时组件不会重挂载，
  // 先把 ref 改成 B，紧接着卸载 cleanup 会把 A 的场景保存到 B —— 用户看到 B 被 A 覆盖。
  // 这里冻结成"本实例所属画布"，随实例生命周期不变（页面已加 key={canvasId} 双保险）。
  const canvasIdRef = useRef(canvasId);
  const [excalidrawApi, setExcalidrawApi] = useState<any>(null);
  // TapNow-style double-click "quick add" menu (viewport coords)
  const [quickAddViewport, setQuickAddViewport] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // Bumped on every change so the provenance-line overlay follows drags/zoom
  const [sceneVersion, setSceneVersion] = useState(0);
  // Last NON-EMPTY selection. Double-clicking empty canvas deselects in
  // Excalidraw, so the quick-add menu must snapshot the selection from
  // BEFORE the click sequence, not read it afterwards.
  const lastSelectionRef = useRef<string[]>([]);
  // Empty-canvas clicks must NOT drop the selection (users complained twice):
  // Excalidraw clears it natively, so we restore the last non-empty selection
  // unless the user explicitly pressed Escape.
  const allowClearRef = useRef(false);
  const restoringRef = useRef(false);
  // Escape is the only way to drop a selection now (blank clicks keep it).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        allowClearRef.current = true;
        lastSelectionRef.current = [];
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Quick-add progress toast (lives here because the menu unmounts on close)
  const [quickAddStatus, setQuickAddStatus] = useState<{
    kind: "busy" | "ok" | "error";
    text: string;
  } | null>(null);
  const prevSelectedIdsRef = useRef<string>("");
  // 撤销 / 重做 / 版本历史共用这一份快照栈。Excalidraw 0.18 的 API 只给了
  // history.clear，没有 undo/redo，所以按钮和版本列表只能自己维护。
  const fallbackHistoryRef = useRef(createHistory({ max: 60 }));
  const historyRef = useRef<CanvasHistory>(historyProp ?? fallbackHistoryRef.current);
  if (historyProp) historyRef.current = historyProp;
  /** 正在把历史快照写回画布 —— 此时触发的 onChange 不能再入栈，否则死循环 */
  const ownApplyingRef = useRef(false);
  const applyingHistoryRef = applyingHistoryRefProp ?? ownApplyingRef;
  const lastSnapshotAtRef = useRef(0);
  /**
   * 自动备份计数器。canvas_versions 原本只在分享面板手动发布时才写入，
   * 用户自己画几小时误删图层就再也找不回来。这里在保存成功后判定，
   * 步数或时间到位就静默存一版。
   */
  const autobackupRef = useRef(createAutobackupState());
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  // Tracks whether the one-time normalization pass has already run
  const normalizedRef = useRef(false);

  // Guard: prevent auto-save until Excalidraw has fully hydrated with initial data.
  // Without this, a page reload can fire onChange with empty elements before
  // initialData is applied, causing a FULL REPLACE that wipes existing content.
  const hydratedRef = useRef(false);
  const initialElementCountRef = useRef(
    initialContent.elements.filter((e) => !e.isDeleted).length,
  );

  // Track pending save payload so we can flush on tab close / unmount
  const pendingSaveRef = useRef<{
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  } | null>(null);

  // Ref to hold initialContent.files for storageUrl lookup in handleChange
  // without adding the full initialContent to the dependency array.
  const initialFilesRef = useRef(initialContent.files);
  initialFilesRef.current = initialContent.files;

  // Separate inline files (ready) from storage URLs (need async fetch)
  const { inlineFiles, pendingUrls } = useMemo(() => {
    const inline: Record<string, Record<string, unknown>> = {};
    const pending: Array<{
      fileId: string;
      url: string;
      meta: Record<string, unknown>;
    }> = [];
    for (const [fileId, fileData] of Object.entries(initialContent.files)) {
      if (typeof fileData.storageUrl === "string" && fileData.storageUrl) {
        pending.push({ fileId, url: fileData.storageUrl, meta: fileData });
      } else {
        inline[fileId] = fileData;
      }
    }
    return { inlineFiles: inline, pendingUrls: pending };
  }, [initialContent.files]);

  // Lazily resolve storage URLs and inject into Excalidraw
  useEffect(() => {
    if (!excalidrawApi || pendingUrls.length === 0) return;
    let cancelled = false;

    async function resolveFiles() {
      const resolved: Record<string, any> = {};
      await Promise.all(
        pendingUrls.map(async ({ fileId, url, meta }) => {
          try {
            const resp = await fetch(url);
            if (!resp.ok) {
              console.warn(
                `[canvas-editor] Failed to fetch file ${fileId}: ${resp.status}`,
              );
              return;
            }
            const blob = await resp.blob();
            const reader = new FileReader();
            const dataURL = await new Promise<string>((resolve, reject) => {
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
            resolved[fileId] = {
              id: meta.id ?? fileId,
              mimeType: meta.mimeType ?? blob.type,
              created: meta.created ?? Date.now(),
              dataURL,
            };
          } catch (err) {
            console.warn(
              `[canvas-editor] Failed to resolve file ${fileId}:`,
              err,
            );
          }
        }),
      );
      if (!cancelled && Object.keys(resolved).length > 0) {
        excalidrawApi.addFiles(Object.values(resolved));
        console.log(
          `[canvas-editor] Resolved ${Object.keys(resolved).length} storage files`,
        );
      }
    }

    resolveFiles();
    return () => {
      cancelled = true;
    };
  }, [excalidrawApi, pendingUrls]);

  // 打开画布后只自动适配一次，避免用户手动缩放后又被拉回
  const fitOnOpenRef = useRef(false);

  const handleExcalidrawApi = useCallback(
    (api: any) => {
      setExcalidrawApi(api);
      // Dev/automation hook: lets scripts inspect & drive the scene
      if (typeof window !== "undefined")
        (window as any).__loomicExcalidraw = api;
      onApiReady?.(api);
      // 打开已有画布时默认是 100% 原尺寸、锚在场景原点：海报这种 1080 方的画
      // 在窗口里只露出左边一条，用户第一眼看到的是「内容偏了 / 缩放有问题」。
      // 打开后自动适配一次；只在首次、且场景里确实有东西时做，之后不再干扰用户视角。
      if (!fitOnOpenRef.current) {
        fitOnOpenRef.current = true;
        // 不能只看 initialContent.elements：画布内容是从服务端水合的，
        // api 就绪这一刻场景常常还是空的，`elements.length > 0` 直接 false，
        // 于是永远不 fit —— 打开就是 100% 锚在原点，手机上甚至只剩 10%。
        // 所以轮询等场景真有元素再 fit，最多等 12 拍。
        // 第一次 fit 时图片可能还没量出真实尺寸，隔一拍再补一次。
        let fitAttempts = 0;
        const fitWhenReady = () => {
          fitAttempts += 1;
          const scene = (api.getSceneElements?.() ?? []) as any[];
          if (scene.length > 0) {
            try {
              api.scrollToContent?.(scene, { fitToContent: true, maxZoom: 1, animate: false });
            } catch {
              /* API 未就绪时忽略 */
            }
            if (fitAttempts < 4) setTimeout(fitWhenReady, 600);
            return;
          }
          if (fitAttempts < 12) setTimeout(fitWhenReady, 400);
        };
        setTimeout(fitWhenReady, 200);
        // 接管上一次没跑完的生图作业（刷新/切页留下的僵尸占位框）。
        //
        // 不能在 api 就绪的这一刻只扫一次：那时场景常常还是空的（画布内容
        // 从服务端水合要晚几百毫秒），扫到 0 个元素就再也不重试 —— 刷新之后
        // 那个「永远生成中」的空壳就是这么留下的。所以轮询等到场景里有东西，
        // 或者等够 8 秒为止。
        let attempts = 0;
        const tryRecover = () => {
          attempts += 1;
          const scene = api.getSceneElements?.() ?? [];
          if (scene.length === 0 && attempts < 10) {
            setTimeout(tryRecover, 800);
            return;
          }
          recoverPendingGenerations(api, accessTokenRef.current, (text, kind) => {
            setQuickAddStatus({ kind, text });
            setTimeout(() => setQuickAddStatus(null), 5000);
          });
        };
        tryRecover();
      }
    },
    [onApiReady, initialContent],
  );

  // Normalize agent-created elements on initial load.
  // Uses DOM text measurement to fix server-side approximation errors.
  useEffect(() => {
    if (!excalidrawApi || normalizedRef.current) return;

    // 兜底：idle 回调可能被 cleanup 取消（StrictMode 的 mount→cleanup→mount 就会），
    // 那样 hydratedRef 永远不会置位，防抖保存/缩略图/卸载兜底全部静默失效 ——
    // 用户在画布上的所有操作刷新后消失，而且没有任何日志。
    // 所以给一个与 idle 并行的定时器：无论 normalize 是否跑成功，1.2s 后允许保存。
    const hydrateFallback = window.setTimeout(() => {
      hydratedRef.current = true;
      try {
        if (historyRef.current.size === 0) {
          historyRef.current.push(
            excalidrawApi.getSceneElements?.() ?? [],
            "打开时",
          );
          onHistoryChange?.();
        }
      } catch {
        /* scene 未就绪时忽略 */
      }
    }, 1200);

    // Run normalization after Excalidraw has loaded fonts.
    // Store the handle so we can cancel on unmount to prevent memory leaks.
    const idleHandle = ric(() => {
      // 只有真正跑到了才标记"已规范化"，否则重跑（StrictMode 会）应当重新调度
      normalizedRef.current = true;
      try {
        const sceneElements = excalidrawApi.getSceneElements();
        // Create mutable copies for normalization
        const mutableElements = sceneElements.map((el: any) => ({ ...el }));
        const { changed } = normalizeCanvasElements(mutableElements);

        if (changed) {
          console.log("[canvas-editor] normalized agent-created elements");
          excalidrawApi.updateScene({
            elements: mutableElements,
            captureUpdate: "NONE",
          });
          // Persist normalized elements to DB
          const files: Record<string, Record<string, unknown>> = {};
          const rawFiles = excalidrawApi.getFiles() as Record<string, any>;
          for (const [id, file] of Object.entries(rawFiles)) {
            files[id] = {
              id: file.id,
              dataURL: file.dataURL,
              mimeType: file.mimeType,
              created: file.created,
            };
          }
          const appState = excalidrawApi.getAppState();
          saveCanvas(accessTokenRef.current, canvasIdRef.current, {
            elements: mutableElements.filter((el: any) => !el.isDeleted),
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridModeEnabled: appState.gridModeEnabled,
            },
            files,
          }).catch((err: Error) =>
            console.warn("[canvas-editor] normalization save failed:", err),
          );
        }
      } catch (err) {
        console.warn("[canvas-editor] normalization failed:", err);
      }

      // Mark hydrated after normalization — auto-save is now safe.
      // Before this point, onChange may fire with incomplete element lists
      // during Excalidraw's internal initialization, which would cause a
      // FULL REPLACE with empty content and silently wipe existing data.
      hydratedRef.current = true;

      // 把打开时的画面记成第 0 格。没有这一格，历史面板一开始是空的，
      // 用户改完第一笔就撤不回原样（栈里只有改动后那一格）。
      try {
        const baseline = excalidrawApi.getSceneElements?.() ?? [];
        if (historyRef.current.size === 0) {
          historyRef.current.push(baseline, "打开时");
          onHistoryChange?.();
        }
      } catch {
        /* scene 还没就绪时忽略，第一次编辑会补上 */
      }
    });
    return () => {
      cic(idleHandle);
      window.clearTimeout(hydrateFallback);
    };
  }, [excalidrawApi, onHistoryChange]);

  const handleChange = useCallback(
    (elements: readonly any[], appState: any) => {
      // Skip auto-save until Excalidraw has fully hydrated with initial data.
      // During initialization, onChange may fire with empty/partial elements
      // which would wipe the persisted canvas via FULL REPLACE.
      if (!hydratedRef.current) return;

      // 快照节流：拖动元素时 onChange 每帧都来，不节流的话 60 格几秒就填满，
      // 撤销一次只退一像素。真正的"最后一格"由下面的保存回调补。
      if (!applyingHistoryRef.current) {
        const now = Date.now();
        if (now - lastSnapshotAtRef.current > 900) {
          lastSnapshotAtRef.current = now;
          const isFirstSnapshot = historyRef.current.size === 0;
          if (
            historyRef.current.push(
              elements,
              isFirstSnapshot ? "打开时" : "自动",
            )
          ) {
            onHistoryChange?.();
          }
        }
      }
      onLocalEdit?.();
      setSceneVersion((v) => v + 1);
      // Track the last non-empty selection (never overwrite with empty),
      // so lineage survives the deselect that precedes a canvas double-click.
      // Clicking empty canvas re-selects the previous element instead of
      // clearing it; Escape is the explicit way to drop a selection.
      try {
        const selected = appState?.selectedElementIds;
        const ids = selected
          ? Object.keys(selected).filter((id) => selected[id])
          : [];
        if (ids.length > 0) {
          lastSelectionRef.current = ids;
          allowClearRef.current = false;
        } else if (
          lastSelectionRef.current.length > 0 &&
          !allowClearRef.current &&
          !restoringRef.current
        ) {
          restoringRef.current = true;
          const restore = lastSelectionRef.current;
          excalidrawApi?.updateScene?.({
            appState: {
              selectedElementIds: Object.fromEntries(
                restore.map((id) => [id, true]),
              ),
            },
            captureUpdate: "UNDOABLE",
          });
          queueMicrotask(() => {
            restoringRef.current = false;
          });
        }
      } catch {
        /* appState may be partial during teardown */
      }

      // --- 1. Debounced save ---
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      // Mark that a save is pending. The full payload is built lazily inside
      // the timeout to avoid constructing the files map on every drag frame.
      pendingSaveRef.current = { elements: [] as any, appState: {}, files: {} };

      saveTimerRef.current = setTimeout(() => {
        // Build the full payload only when the debounce fires
        const files: Record<string, Record<string, unknown>> = {};
        if (excalidrawApi) {
          const rawFiles = excalidrawApi.getFiles() as Record<string, any>;
          for (const [id, file] of Object.entries(rawFiles)) {
            files[id] = {
              id: file.id,
              dataURL: file.dataURL,
              mimeType: file.mimeType,
              created: file.created,
            };
          }
        }
        const content = {
          elements: elements.filter((el: any) => !el.isDeleted) as Record<
            string,
            unknown
          >[],
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            gridModeEnabled: appState.gridModeEnabled,
          },
          files,
        };
        pendingSaveRef.current = content;

        saveCanvas(accessTokenRef.current, canvasId, content)
          .then(() => {
            if (pendingSaveRef.current === content) {
              pendingSaveRef.current = null;
            }
            // 自动版本备份。放在保存成功之后 —— 版本存的是服务端 canvases.content，
            // 提前存会兜下一份旧内容，等于给用户一个假的"安全网"。
            autobackupRef.current.steps += 1;
            const now = Date.now();
            if (!shouldBackup(autobackupRef.current, now)) return;
            autobackupRef.current = markBackedUp(autobackupRef.current, now);
            publishCanvasVersion(
              accessTokenRef.current,
              canvasId,
              autobackupLabel(now),
            ).catch((err) => {
              // 备份失败不打扰用户：他此刻在画图，不是在看日志。
              // 但留一条 warn，出问题时能查。
              console.warn("[canvas-editor] auto backup failed:", err);
            });
          })
          .catch((err) => console.error("[canvas-editor] save failed:", err));
      }, SAVE_DEBOUNCE_MS);

      // --- 2. Debounced thumbnail (runs much less frequently than save) ---
      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);
      thumbnailTimerRef.current = setTimeout(async () => {
        if (!excalidrawApi) return;
        try {
          const sceneElements = excalidrawApi.getSceneElements();
          const sceneFiles = excalidrawApi.getFiles();
          if (!sceneElements.length) return;

          const { exportToBlob } = await import("@excalidraw/excalidraw");
        const blob = await exportToBlob({
            elements: sceneElements,
            appState: { exportBackground: true },
            files: sceneFiles,
            mimeType: "image/webp",
            quality: 0.8,
            maxWidthOrHeight: THUMBNAIL_MAX_SIZE,
          });

          console.log(
            "[canvas-editor] uploading thumbnail, blob size:",
            blob.size,
          );
          await uploadThumbnail(accessTokenRef.current, projectId, blob);
          console.log("[canvas-editor] thumbnail uploaded OK");
        } catch (err) {
          console.warn(
            "[canvas-editor] thumbnail generation/upload failed:",
            err,
          );
        }
      }, THUMBNAIL_DEBOUNCE_MS);

      // --- 3. Selection change detection ---
      // Cheap string comparison avoids unnecessary downstream re-renders.
      const selectedIds = appState.selectedElementIds
        ? Object.keys(appState.selectedElementIds as Record<string, boolean>)
            .filter(
              (id) =>
                (appState.selectedElementIds as Record<string, boolean>)[id],
            )
            .sort()
            .join(",")
        : "";

      if (selectedIds !== prevSelectedIdsRef.current) {
        prevSelectedIdsRef.current = selectedIds;
        if (onSelectionChangeRef.current) {
          if (!selectedIds) {
            onSelectionChangeRef.current([]);
          } else {
            const idSet = new Set(selectedIds.split(","));
            const selFiles: Record<string, any> =
              excalidrawApi?.getFiles() ?? {};
            const selected: CanvasSelectedElement[] = elements
              .filter((el: any) => idSet.has(el.id) && !el.isDeleted)
              .map((el: any) => {
                const base: CanvasSelectedElement = {
                  id: el.id,
                  type: el.type,
                  x: el.x ?? 0,
                  y: el.y ?? 0,
                  width: el.width ?? 0,
                  height: el.height ?? 0,
                };
                if (el.type === "text" && el.text) {
                  base.text = el.text;
                }
                if (el.type === "image" && el.fileId) {
                  base.fileId = el.fileId;
                  const file = selFiles[el.fileId];
                  if (file?.dataURL) {
                    base.dataUrl = file.dataURL;
                  }
                  // Prefer storage URL over base64 dataUrl for message attachments.
                  // Sources: 1) element customData (model-generated images)
                  //          2) initial canvas content files (server-resolved URLs)
                  const sUrl =
                    el.customData?.storageUrl ??
                    initialFilesRef.current[el.fileId]?.storageUrl;
                  if (typeof sUrl === "string" && sUrl) {
                    base.storageUrl = sUrl;
                  }
                }
                return base;
              });
            onSelectionChangeRef.current(selected);
          }
        }
      }
    },
    [canvasId, projectId, excalidrawApi],
  );

  // Register screenshot RPC handler so the server can request canvas captures
  useEffect(() => {
    if (!ws || !excalidrawApi) return;

    const cleanup = ws.registerRPC("canvas.screenshot", async (params) => {
      const {
        mode,
        region,
        max_dimension = 1024,
      } = params as {
        mode: string;
        region?: { x: number; y: number; width: number; height: number };
        max_dimension?: number;
      };

      const allElements = excalidrawApi
        .getSceneElements()
        .filter((e: any) => !e.isDeleted);
      const appState = excalidrawApi.getAppState();
      const files = excalidrawApi.getFiles();

      let elements = allElements;

      if (mode === "region" && region) {
        elements = allElements.filter((el: any) => {
          const ex = (el.x as number) ?? 0;
          const ey = (el.y as number) ?? 0;
          const ew = (el.width as number) ?? 0;
          const eh = (el.height as number) ?? 0;
          return !(
            ex + ew < region.x ||
            ex > region.x + region.width ||
            ey + eh < region.y ||
            ey > region.y + region.height
          );
        });
      } else if (mode === "viewport") {
        const zoom = (appState.zoom?.value as number) ?? 1;
        const sx = -((appState.scrollX as number) ?? 0);
        const sy = -((appState.scrollY as number) ?? 0);
        const vw = ((appState.width as number) ?? 1920) / zoom;
        const vh = ((appState.height as number) ?? 1080) / zoom;
        elements = allElements.filter((el: any) => {
          const ex = (el.x as number) ?? 0;
          const ey = (el.y as number) ?? 0;
          const ew = (el.width as number) ?? 0;
          const eh = (el.height as number) ?? 0;
          return !(
            ex + ew < sx ||
            ex > sx + vw ||
            ey + eh < sy ||
            ey > sy + vh
          );
        });
      }

      const { exportToBlob } = await import("@excalidraw/excalidraw");
      const blob = await exportToBlob({
        elements,
        appState: { ...appState, exportBackground: true },
        files,
        maxWidthOrHeight: max_dimension,
        mimeType: "image/png",
      });

      // Convert blob to base64 data URL directly (no upload needed --
      // the image is passed inline to the model for visual understanding)
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () =>
          reject(new Error("Failed to convert screenshot to data URL"));
        reader.readAsDataURL(blob);
      });

      const bmp = await createImageBitmap(blob);
      const width = bmp.width;
      const height = bmp.height;
      bmp.close();

      return { url: dataUrl, width, height };
    });

    return cleanup;
  }, [ws, excalidrawApi, canvasId]);

  // Build a full save payload from current Excalidraw state.
  // Used by both beforeunload and unmount to flush pending changes.
  const buildSavePayload = useCallback(() => {
    if (!excalidrawApi) return null;
    // Never flush before hydration — Excalidraw may not have loaded elements yet
    if (!hydratedRef.current) return null;
    try {
      const sceneElements = excalidrawApi.getSceneElements();
      const rawFiles = excalidrawApi.getFiles() as Record<string, any>;
      const appState = excalidrawApi.getAppState();

      // Safety: refuse to save empty when we loaded with elements — prevents
      // race conditions from wiping canvas content during page teardown.
      const liveCount = sceneElements.filter((el: any) => !el.isDeleted).length;
      if (liveCount === 0 && initialElementCountRef.current > 0) {
        console.warn(
          "[canvas-editor] skipping save: 0 elements but loaded with",
          initialElementCountRef.current,
        );
        return null;
      }
      const files: Record<string, Record<string, unknown>> = {};
      for (const [id, file] of Object.entries(rawFiles)) {
        files[id] = {
          id: file.id,
          dataURL: file.dataURL,
          mimeType: file.mimeType,
          created: file.created,
        };
      }
      return {
        elements: sceneElements.filter((el: any) => !el.isDeleted),
        appState: {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridModeEnabled: appState.gridModeEnabled,
        },
        files,
      };
    } catch (err) {
      console.warn(
        "[canvas-editor] failed to build save payload on flush:",
        err,
      );
      return null;
    }
  }, [excalidrawApi]);

  // Keep buildSavePayload accessible without stale closures
  const buildSavePayloadRef = useRef(buildSavePayload);
  buildSavePayloadRef.current = buildSavePayload;

  // Flush pending save on page close (beforeunload) and component unmount
  useEffect(() => {
    const flushBeforeUnload = () => {
      if (!pendingSaveRef.current) return;

      // Build the real payload since pendingSaveRef may hold a placeholder
      const payload = buildSavePayloadRef.current();
      if (!payload) return;

      // Use fetch with keepalive to ensure the request survives page teardown.
      // keepalive requests are limited to 64 KiB total in-flight per page; for
      // canvases with very large embedded files this may exceed the limit, but
      // it's the best-effort approach -- sendBeacon has the same constraint.
      const url = `${getServerBaseUrl()}/api/canvases/${canvasIdRef.current}`;
      try {
        fetch(url, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessTokenRef.current}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ content: payload }),
          keepalive: true,
        });
      } catch {
        // Best-effort -- nothing we can do if it fails during page teardown
      }
      pendingSaveRef.current = null;
    };

    window.addEventListener("beforeunload", flushBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", flushBeforeUnload);

      // Cancel pending debounce timers
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);

      // Flush pending save on component unmount (e.g. SPA navigation)
      if (pendingSaveRef.current) {
        const payload = buildSavePayloadRef.current();
        if (payload) {
          saveCanvas(
            accessTokenRef.current,
            canvasIdRef.current,
            payload,
          ).catch(console.error);
        }
        pendingSaveRef.current = null;
      }
    };
  }, []);

  // Render custom embeddable content for video elements on canvas.
  // Excalidraw calls this for every embeddable element; we intercept video URLs
  // and render an inline player, falling back to default for everything else.
  const renderEmbeddable = useCallback((element: any, _appState: any) => {
    const link = element?.link;
    if (typeof link === "string" && isVideoUrl(link)) {
      return (
        <VideoCanvasElement
          src={link}
          width={element.width ?? 640}
          height={element.height ?? 360}
        />
      );
    }
    // Return null to let Excalidraw handle non-video embeddables with default behavior
    return null;
  }, []);

  // Allow any URL as a valid embeddable so our video links are accepted
  const validateEmbeddable = useCallback(() => true, []);

  // TapNow-style: double-click on EMPTY canvas space opens the quick-add
  // menu at the pointer. Double-clicks over existing elements are left to
  // Excalidraw itself (e.g. editing a text node).
  const containerDivRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = containerDivRef.current;
    if (!container) return;
    const onDblClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName !== "CANVAS") return;
      const api = excalidrawApi;
      if (!api) return;
      let scene: { x: number; y: number };
      let hitElement = false;
      try {
        // excalidrawAPI has no viewportToSceneCoords — convert manually:
        // scene = (viewport - offset) / zoom - scroll
        const app = api.getAppState();
        const zoom = app?.zoom?.value ?? 1;
        scene = {
          x: (e.clientX - (app?.offsetLeft ?? 0)) / zoom - (app?.scrollX ?? 0),
          y: (e.clientY - (app?.offsetTop ?? 0)) / zoom - (app?.scrollY ?? 0),
        };
        hitElement = api
          .getSceneElements()
          .some(
            (el: any) =>
              !el.isDeleted &&
              scene.x >= (el.x ?? 0) &&
              scene.x <= (el.x ?? 0) + (el.width ?? 0) &&
              scene.y >= (el.y ?? 0) &&
              scene.y <= (el.y ?? 0) + (el.height ?? 0),
          );
      } catch (err) {
        console.warn("[quick-add] dblclick probe failed:", err);
        return;
      }
      (window as any).__qaDebug = { scene, hitElement };
      if (hitElement) return;
      // 空处双击：面板接管这次双击。不拦住的话白板会同时开一个文本编辑框，
      // 用户拿到的是「快速生成面板 + 一个待输入的文本光标」，两边都抢焦点。
      e.stopPropagation();
      e.preventDefault();
      setQuickAddViewport({ x: e.clientX, y: e.clientY });
    };
    // Capture phase: Excalidraw stops propagation of its own dblclick
    // handling on the canvas element, so bubble-phase listeners never fire.
    // The hit-test below keeps element double-clicks (e.g. text editing)
    // untouched.
    container.addEventListener("dblclick", onDblClick, true);
    return () => container.removeEventListener("dblclick", onDblClick, true);
  }, [excalidrawApi]);

  return (
    <ErrorBoundary
      onError={(err) => console.error("[canvas-editor] render crashed:", err)}
    >
      <div
        ref={containerDivRef}
        className="h-full w-full relative loomic-dotgrid"
      >
        <Excalidraw
          langCode={locale === "en" ? "en" : "zh-CN"}
          // 白板库自带的主菜单里有「打开/保存到文件/导出图片/社交链接」，
          // Electron 里点社交链接会真的弹出系统浏览器（用户报的「一点画布跳到浏览器」）。
          // 这些能力本产品自己有对应入口（顶栏导出、素材面板），关掉减少误触。
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              export: false,
              saveAsImage: false,
              clearCanvas: false,
              changeViewBackgroundColor: false,
              toggleTheme: false,
            },
          }}
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          initialData={{
            elements: initialContent.elements as any,
            appState: initialContent.appState as any,
            files: inlineFiles as any,
          }}
          onChange={handleChange}
          excalidrawAPI={handleExcalidrawApi}
          renderEmbeddable={renderEmbeddable}
          validateEmbeddable={validateEmbeddable}
        />
        {quickAddViewport && excalidrawApi && (
          <CanvasQuickAdd
            accessToken={accessToken}
            viewport={quickAddViewport}
            excalidrawApi={excalidrawApi}
            onClose={() => setQuickAddViewport(null)}
            onStatus={setQuickAddStatus}
            lastSelectedIds={lastSelectionRef.current}
            onConsumeSelection={() => {
              lastSelectionRef.current = [];
            }}
          />
        )}
        {excalidrawApi && (
          <>
            <CanvasLineOverlay api={excalidrawApi} version={sceneVersion} />
            <CanvasSelectionBadge api={excalidrawApi} version={sceneVersion} />
            <CanvasPropertiesPanel api={excalidrawApi} version={sceneVersion} />
          </>
        )}
        {excalidrawApi && (
          <CanvasMinimap api={excalidrawApi} version={sceneVersion} />
        )}
        {quickAddStatus && (
          <div
            className={`fixed bottom-24 right-4 z-[60] flex max-w-72 items-center gap-2 rounded-xl border bg-card/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur ${
              quickAddStatus.kind === "error"
                ? "text-destructive"
                : "text-foreground"
            }`}
          >
            {quickAddStatus.kind === "busy" && (
              <svg
                aria-hidden="true"
                className="size-3.5 shrink-0 animate-spin text-muted-foreground"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <path d="M12 3a9 9 0 1 0 9 9" strokeLinecap="round" />
              </svg>
            )}
            <span>{quickAddStatus.text}</span>
          </div>
        )}
        {excalidrawApi && (
          <CanvasAIToolbar
            accessToken={accessToken}
            excalidrawApi={excalidrawApi}
          />
        )}
        {excalidrawApi && (
          <MemoizedCanvasToolMenu
            accessToken={accessToken}
            excalidrawApi={excalidrawApi}
            leftPanelOpen={leftPanelOpen ?? false}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
