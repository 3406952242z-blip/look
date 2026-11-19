"use client";

import {
  ArrowUpRight,
  Circle,
  Clapperboard,
  Hand,
  ImageUp,
  Layers,
  LayoutGrid,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Presentation,
  Sparkles,
  Square,
  Type,
  Video,
} from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isVideoUrl } from "../lib/canvas-elements";
import {
  type ImageGeneratorData,
  createImageGeneratorElement,
  getImageGeneratorData,
  isImageGeneratorElement,
} from "../lib/canvas-image-generator";
import {
  type VideoGeneratorData,
  createVideoGeneratorElement,
  getVideoGeneratorData,
  isVideoGeneratorElement,
} from "../lib/canvas-video-generator";
import { createSubject } from "../lib/server-api";
import { BatchGenerateDialog } from "./canvas/batch-generate-dialog";
import { ImageEditModal } from "./canvas/image-edit-modal";
import { ImageGeneratorPanel } from "./canvas/image-generator-panel";
import { PitchDeckDialog } from "./canvas/pitch-deck-dialog";
import { StoryboardDialog } from "./canvas/storyboard-dialog";
import { SubjectLibraryDialog } from "./canvas/subject-library-dialog";

/** Floating trigger shown under a selected image element: AI 编辑 + 存为主体. */
function ImageEditTrigger({
  bounds,
  canvasScrollZoom,
  accessToken,
  excalidrawApi,
  sourceId,
  onEdit,
}: {
  bounds: { x: number; y: number; width: number; height: number };
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  accessToken: string;
  excalidrawApi: any;
  sourceId: string;
  onEdit: () => void;
}) {
  const { t } = useLocale();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const screenX = (bounds.x + canvasScrollZoom.scrollX) * canvasScrollZoom.zoom;
  const screenY =
    (bounds.y + bounds.height + canvasScrollZoom.scrollY) *
      canvasScrollZoom.zoom +
    8;

  const handleSaveSubject = async () => {
    if (saving || saved) return;
    const el = excalidrawApi
      ?.getSceneElements?.()
      .find((e: any) => e.id === sourceId);
    const files = excalidrawApi?.getFiles?.() ?? {};
    const dataURL: string | undefined = el?.fileId
      ? files[el.fileId]?.dataURL
      : undefined;
    if (!dataURL) return;
    setSaving(true);
    try {
      const title: string = el?.customData?.title ?? "";
      await createSubject(accessToken, {
        name: title
          ? title.slice(0, 60)
          : `主体-${new Date().toLocaleTimeString()}`,
        category: "other",
        imageDataUrl: dataURL,
      });
      setSaved(true);
    } catch (e) {
      console.error("[save-subject] failed:", e);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      style={{ left: screenX, top: screenY, zIndex: 100 }}
      className="fixed flex items-center gap-1"
    >
      <button
        type="button"
        onClick={onEdit}
        className="flex items-center gap-1.5 rounded-full border-[0.5px] border-accent bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-card backdrop-blur-lg hover:bg-accent/10"
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M7.314 1.451a5.527 5.527 0 0 0 5.519 5.242v.614a5.527 5.527 0 0 0-5.519 5.242l-.007.284h-.614l-.007-.284a5.527 5.527 0 0 0-5.519-5.242v-.614a5.527 5.527 0 0 0 5.519-5.242l.007-.284h.614zm4.31 8.125c.042.835.733 1.5 1.58 1.5v.176c-.847 0-1.538.664-1.58 1.5l-.002.081h-.176l-.002-.081a1.58 1.58 0 0 0-1.579-1.5v-.176c.846 0 1.537-.665 1.58-1.5l.001-.08h.176zM7 4.204A6.6 6.6 0 0 1 4.205 7 6.6 6.6 0 0 1 7 9.795 6.6 6.6 0 0 1 9.794 7 6.6 6.6 0 0 1 7 4.204" />
        </svg>
        {t("AI 编辑")}
      </button>
      <button
        type="button"
        onClick={() => void handleSaveSubject()}
        disabled={saving || saved}
        className="flex items-center gap-1.5 rounded-full border-[0.5px] border-border bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-card backdrop-blur-lg hover:bg-muted disabled:opacity-60"
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M16 2H8C6.34 2 5 3.34 5 5v14c0 1.66 1.34 3 3 3h8c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3zm-2 14h-4v-2h4v2zm0-4h-4V8h4v4z" />
        </svg>
        {saving ? "保存中…" : saved ? "已存主体" : "存为主体"}
      </button>
    </div>,
    document.body,
  );
}
import { useLocale } from "@/lib/i18n";
import { VideoGeneratorPanel } from "./canvas/video-generator-panel";
import { VideoPlayerPanel } from "./canvas/video-player-panel";

type ToolType =
  | "hand"
  | "selection"
  | "rectangle"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
  | "image";

const TOOL_GROUPS: (ToolType | null)[] = [
  "hand",
  "selection",
  null,
  "rectangle",
  "ellipse",
  "arrow",
  "line",
  "freedraw",
  null,
  "text",
  "image",
];

const TOOL_ICONS: Record<
  ToolType,
  React.ComponentType<{ className?: string }>
> = {
  hand: Hand,
  selection: MousePointer2,
  rectangle: Square,
  ellipse: Circle,
  arrow: ArrowUpRight,
  line: Minus,
  freedraw: Pencil,
  text: Type,
  image: ImageUp,
};

const TOOL_LABELS: Record<ToolType, string> = {
  hand: "拖拽画布 (H)",
  selection: "选择 (V)",
  rectangle: "矩形 (R)",
  ellipse: "椭圆 (O)",
  arrow: "箭头 (A)",
  line: "直线 (L)",
  freedraw: "画笔 (P)",
  text: "文字 (T)",
  image: "图片 (9)",
};

type CanvasToolMenuProps = {
  accessToken: string;
  excalidrawApi: any;
  leftPanelOpen?: boolean;
};

/** Memoized shimmer overlay for a single generating element */
const GeneratingOverlay = memo(function GeneratingOverlay({
  id,
  screenX,
  screenY,
  screenW,
  screenH,
  model,
}: {
  id: string;
  screenX: number;
  screenY: number;
  screenW: number;
  screenH: number;
  model?: string;
}) {
  const { t } = useLocale();
  return (
    <div
      key={id}
      className="pointer-events-none fixed overflow-hidden rounded-[10px]"
      style={{
        left: screenX,
        top: screenY,
        width: screenW,
        height: screenH,
        zIndex: 99,
      }}
    >
      <div className="absolute inset-0 flex flex-col items-center justify-center bg-muted">
        <svg
          aria-hidden="true"
          className="h-12 w-12 text-muted-foreground/40"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
        </svg>
        {model && (
          <span className="mt-2 rounded-full bg-foreground/5 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            {model
              .split("/")
              .pop()
              ?.split("-")
              .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
              .join(" ")}
          </span>
        )}
        <span className="mt-1 text-xs text-muted-foreground">
          Generating...
        </span>
      </div>
      <div className="absolute inset-0 animate-shimmer-scan">
        <div
          className="h-full w-1/2"
          style={{
            background:
              "linear-gradient(110deg, transparent 0%, rgba(255,255,255,0.5) 50%, transparent 100%)",
          }}
        />
      </div>
    </div>
  );
});

export function CanvasToolMenu({
  accessToken,
  excalidrawApi,
  leftPanelOpen,
}: CanvasToolMenuProps) {
  const { t } = useLocale();
  const [activeTool, setActiveTool] = useState<string>("selection");
  // 一次性生成流程的折叠菜单
  const [moreOpen, setMoreOpen] = useState(false);

  // Image generator state
  const [activeGeneratorId, setActiveGeneratorId] = useState<string | null>(
    null,
  );
  const [generatorData, setGeneratorData] = useState<ImageGeneratorData | null>(
    null,
  );
  const [generatorBounds, setGeneratorBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // Video generator state
  const [activeVideoGenId, setActiveVideoGenId] = useState<string | null>(null);
  const [videoGenData, setVideoGenData] = useState<VideoGeneratorData | null>(
    null,
  );
  const [videoGenBounds, setVideoGenBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // Video player state (for completed video elements)
  const [activeVideoPlayerId, setActiveVideoPlayerId] = useState<string | null>(
    null,
  );
  const [videoPlayerData, setVideoPlayerData] = useState<{
    videoUrl: string;
    mimeType: string;
    durationSeconds?: number;
    title?: string;
  } | null>(null);
  const [videoPlayerBounds, setVideoPlayerBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // Image edit (圈选重绘 / 扩图) state
  const [activeEditImageId, setActiveEditImageId] = useState<string | null>(
    null,
  );
  const [editImageBounds, setEditImageBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [editTarget, setEditTarget] = useState<{
    id: string;
    fileId: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // P1 dialogs
  const [showSubjectLibrary, setShowSubjectLibrary] = useState(false);

  const [showBatchDialog, setShowBatchDialog] = useState(false);
  const [showDeckDialog, setShowDeckDialog] = useState(false);
  const [showStoryboardDialog, setShowStoryboardDialog] = useState(false);

  const [canvasScrollZoom, setCanvasScrollZoom] = useState({
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
  });

  // Track generating elements for shimmer overlay
  const [generatingElements, setGeneratingElements] = useState<
    Array<{
      id: string;
      screenX: number;
      screenY: number;
      screenW: number;
      screenH: number;
      model?: string;
    }>
  >([]);

  // Keep activeGeneratorId / activeVideoGenId accessible inside onChange without causing re-subscription
  const activeGeneratorIdRef = useRef(activeGeneratorId);
  activeGeneratorIdRef.current = activeGeneratorId;
  const activeVideoGenIdRef = useRef(activeVideoGenId);
  activeVideoGenIdRef.current = activeVideoGenId;
  const activeVideoPlayerIdRef = useRef(activeVideoPlayerId);
  activeVideoPlayerIdRef.current = activeVideoPlayerId;
  const activeEditImageIdRef = useRef(activeEditImageId);
  activeEditImageIdRef.current = activeEditImageId;

  const closeEditPanel = useCallback(() => {
    setActiveEditImageId(null);
    setEditImageBounds(null);
  }, []);

  // Track previous generating element IDs to avoid re-renders when nothing changed
  const prevGeneratingKeyRef = useRef("");

  // Helper: close all generator / player panels
  const closeAllPanels = useCallback(() => {
    setActiveGeneratorId(null);
    setGeneratorData(null);
    setGeneratorBounds(null);
    setActiveVideoGenId(null);
    setVideoGenData(null);
    setVideoGenBounds(null);
    setActiveVideoPlayerId(null);
    setVideoPlayerData(null);
    setVideoPlayerBounds(null);
    setActiveEditImageId(null);
    setEditImageBounds(null);
  }, []);

  // Subscribe to Excalidraw changes.
  // This fires on every frame during drag / drawing, so we must be very
  // careful to avoid unnecessary state updates that trigger re-renders.
  useEffect(() => {
    if (!excalidrawApi) return;

    const unsubscribe = excalidrawApi.onChange(
      (elements: any[], appState: any) => {
        // --- Tool sync (cheap string comparison, skip if unchanged) ---
        const tool = appState?.activeTool?.type;
        if (tool)
          setActiveTool((prev: string) => (prev === tool ? prev : tool));

        const scrollX = appState?.scrollX ?? 0;
        const scrollY = appState?.scrollY ?? 0;
        const zoom = appState?.zoom?.value ?? 1;
        // Only update scroll/zoom state if values actually changed
        setCanvasScrollZoom((prev) => {
          if (
            prev.scrollX === scrollX &&
            prev.scrollY === scrollY &&
            prev.zoom === zoom
          )
            return prev;
          return { scrollX, scrollY, zoom };
        });

        // --- Selection-based panel management ---
        const selectedIds = appState?.selectedElementIds ?? {};
        const selectedElements = elements.filter(
          (el: any) => selectedIds[el.id] && !el.isDeleted,
        );

        const currentId = activeGeneratorIdRef.current;
        const currentVideoId = activeVideoGenIdRef.current;

        if (selectedElements.length === 1) {
          const sel = selectedElements[0];
          if (activeEditImageIdRef.current && sel.type !== "image") {
            closeEditPanel();
          }

          if (isImageGeneratorElement(sel)) {
            // Only update if the selected generator changed
            if (currentId !== sel.id) {
              const data = getImageGeneratorData(sel);
              setActiveGeneratorId(sel.id as string);
              setGeneratorData(data);
              if (currentVideoId) {
                setActiveVideoGenId(null);
                setVideoGenData(null);
                setVideoGenBounds(null);
              }
              if (activeVideoPlayerIdRef.current) {
                setActiveVideoPlayerId(null);
                setVideoPlayerData(null);
                setVideoPlayerBounds(null);
              }
            }
            // Always update bounds (element may have been moved/resized)
            setGeneratorBounds({
              x: sel.x as number,
              y: sel.y as number,
              width: sel.width as number,
              height: sel.height as number,
            });
          } else if (isVideoGeneratorElement(sel)) {
            if (currentVideoId !== sel.id) {
              const data = getVideoGeneratorData(sel);
              setActiveVideoGenId(sel.id as string);
              setVideoGenData(data);
              if (currentId) {
                setActiveGeneratorId(null);
                setGeneratorData(null);
                setGeneratorBounds(null);
              }
              if (activeVideoPlayerIdRef.current) {
                setActiveVideoPlayerId(null);
                setVideoPlayerData(null);
                setVideoPlayerBounds(null);
              }
            }
            setVideoGenBounds({
              x: sel.x as number,
              y: sel.y as number,
              width: sel.width as number,
              height: sel.height as number,
            });
          } else if (
            sel.type === "embeddable" &&
            (isVideoUrl(sel.link as string) || sel.customData?.isVideo === true)
          ) {
            if (activeEditImageIdRef.current) closeEditPanel();
            if (activeVideoPlayerIdRef.current !== sel.id) {
              const videoLink = sel.link as string;
              setActiveVideoPlayerId(sel.id as string);
              setVideoPlayerData({
                videoUrl: videoLink,
                mimeType: (sel.customData?.mimeType as string) ?? "video/mp4",
                ...(sel.customData?.durationSeconds != null
                  ? {
                      durationSeconds: sel.customData.durationSeconds as number,
                    }
                  : {}),
                ...(sel.customData?.title != null
                  ? { title: sel.customData.title as string }
                  : {}),
              });
              if (currentId) {
                setActiveGeneratorId(null);
                setGeneratorData(null);
                setGeneratorBounds(null);
              }
              if (currentVideoId) {
                setActiveVideoGenId(null);
                setVideoGenData(null);
                setVideoGenBounds(null);
              }
            }
            setVideoPlayerBounds({
              x: sel.x as number,
              y: sel.y as number,
              width: sel.width as number,
              height: sel.height as number,
            });
          } else if (sel.type === "image" && (sel.fileId as string)) {
            // P0: selected a real image element -- offer 圈选重绘 / 扩图
            if (activeEditImageIdRef.current !== sel.id) {
              setActiveEditImageId(sel.id as string);
              if (currentId) {
                setActiveGeneratorId(null);
                setGeneratorData(null);
                setGeneratorBounds(null);
              }
              if (currentVideoId) {
                setActiveVideoGenId(null);
                setVideoGenData(null);
                setVideoGenBounds(null);
              }
              if (activeVideoPlayerIdRef.current) {
                setActiveVideoPlayerId(null);
                setVideoPlayerData(null);
                setVideoPlayerBounds(null);
              }
            }
            setEditImageBounds({
              x: sel.x as number,
              y: sel.y as number,
              width: sel.width as number,
              height: sel.height as number,
            });
          } else {
            // Neither generator nor video player -- close all if any was open
            if (currentId || currentVideoId || activeVideoPlayerIdRef.current) {
              closeAllPanels();
            }
            if (activeEditImageIdRef.current) closeEditPanel();
          }
        } else {
          // Zero or multiple selected -- close all panels if any was open
          if (currentId || currentVideoId || activeVideoPlayerIdRef.current) {
            closeAllPanels();
          }
        }

        // --- Generating elements shimmer overlay ---
        // Build a stable key so we skip setState when the generating set is unchanged.
        const generatingRaw = elements.filter(
          (el: any) =>
            !el.isDeleted &&
            (isImageGeneratorElement(el) || isVideoGeneratorElement(el)) &&
            el.customData?.status === "generating",
        );

        // Identity check: IDs + scene positions + viewport state. Scroll and
        // zoom MUST be part of the key, otherwise panning/zooming keeps the
        // fixed-position overlays at stale screen coordinates (they detach
        // from their placeholder elements).
        const genKey =
          generatingRaw
            .map(
              (el: any) => `${el.id}:${el.x}:${el.y}:${el.width}:${el.height}`,
            )
            .join("|") + `@${scrollX}:${scrollY}:${zoom}`;

        if (genKey !== prevGeneratingKeyRef.current) {
          prevGeneratingKeyRef.current = genKey;
          const generating = generatingRaw.map((el: any) => ({
            id: el.id as string,
            screenX: ((el.x as number) + scrollX) * zoom,
            screenY: ((el.y as number) + scrollY) * zoom,
            screenW: (el.width as number) * zoom,
            screenH: (el.height as number) * zoom,
            ...(el.customData?.model
              ? { model: el.customData.model as string }
              : {}),
          }));
          setGeneratingElements(generating);
        }
      },
    );

    return unsubscribe;
  }, [excalidrawApi, closeAllPanels]);

  const handleToolChange = useCallback(
    (tool: ToolType) => {
      excalidrawApi?.setActiveTool({ type: tool });
    },
    [excalidrawApi],
  );

  const handleCreateImageGenerator = useCallback(() => {
    if (!excalidrawApi) return;
    const elementId = createImageGeneratorElement(excalidrawApi);
    // Select the newly created element so onChange recognises it
    excalidrawApi.updateScene({
      appState: { selectedElementIds: { [elementId]: true } },
    });
    setActiveGeneratorId(elementId);
    // Read back the created element to populate initial state
    const elements = excalidrawApi.getSceneElements();
    const el = elements.find((e: any) => e.id === elementId);
    if (el) {
      setGeneratorData(getImageGeneratorData(el));
      setGeneratorBounds({
        x: el.x as number,
        y: el.y as number,
        width: el.width as number,
        height: el.height as number,
      });
    }
  }, [excalidrawApi]);

  // TapNow-style empty-canvas chips dispatch quick actions; the empty hint
  // lives in a sibling component, so it talks to us through a window event.
  useEffect(() => {
    function onQuickAction(e: Event) {
      const action = (e as CustomEvent<string>).detail;
      if (action === "image") {
        handleCreateImageGenerator();
      } else if (action === "batch") {
        setShowBatchDialog(true);
      } else if (action === "subjects") {
        setShowSubjectLibrary(true);
      } else if (action === "storyboard") {
        setShowStoryboardDialog(true);
      } else if (action === "deck") {
        setShowDeckDialog(true);
      }
    }
    window.addEventListener("loomic:quick-action", onQuickAction);
    return () =>
      window.removeEventListener("loomic:quick-action", onQuickAction);
  }, [handleCreateImageGenerator]);

  const handleCloseGenerator = useCallback(() => {
    setActiveGeneratorId(null);
    setGeneratorData(null);
    setGeneratorBounds(null);
  }, []);

  const handleCreateVideoGenerator = useCallback(() => {
    if (!excalidrawApi) return;
    const videoId = createVideoGeneratorElement(excalidrawApi, {
      aspectRatio: "16:9",
    });
    excalidrawApi.updateScene({
      appState: { selectedElementIds: { [videoId]: true } },
    });
    setActiveVideoGenId(videoId);
    // Read back the created element to populate initial state
    const elements = excalidrawApi.getSceneElements();
    const el = elements.find((e: any) => e.id === videoId);
    if (el) {
      setVideoGenData(getVideoGeneratorData(el));
      setVideoGenBounds({
        x: el.x as number,
        y: el.y as number,
        width: el.width as number,
        height: el.height as number,
      });
    }
  }, [excalidrawApi]);

  const handleCloseVideoGenerator = useCallback(() => {
    setActiveVideoGenId(null);
    setVideoGenData(null);
    setVideoGenBounds(null);
  }, []);

  const handleCloseVideoPlayer = useCallback(() => {
    setActiveVideoPlayerId(null);
    setVideoPlayerData(null);
    setVideoPlayerBounds(null);
  }, []);

  return (
    <>
      <div
        className="absolute z-30 flex flex-col items-center gap-0.5 rounded-2xl p-1 bg-card/75 backdrop-blur-lg border border-border shadow-card transition-[left,transform] duration-200 max-h-[calc(100vh-200px)] overflow-y-auto [&::-webkit-scrollbar]:hidden"
        style={{
          left: leftPanelOpen ? "152px" : "12px",
          top: "50%",
          transform: "translateY(-50%)",
        }}
      >
        {/* Standard Excalidraw tools */}
        {TOOL_GROUPS.map((tool, i) => {
          if (tool === null) {
            return (
              <div
                key={`sep-${i}`}
                className="my-1 h-px w-7 rounded-full bg-foreground/25"
              />
            );
          }

          const Icon = TOOL_ICONS[tool];
          const isActive = activeTool === tool;

          return (
            <button
              key={tool}
              type="button"
              title={t(TOOL_LABELS[tool])}
              aria-label={t(TOOL_LABELS[tool])}
              onMouseDown={(e) => {
                e.preventDefault();
                handleToolChange(tool);
              }}
              className={`flex items-center justify-center h-9 w-8 rounded-[10px] transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 outline-none ${
                isActive
                  ? "bg-foreground/[0.08] text-foreground"
                  : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"
              }`}
            >
              <Icon className="size-[16px]" />
            </button>
          );
        })}

        {/* Separator before AI tools */}
        <div className="my-1 h-px w-7 rounded-full bg-foreground/25" />

        {/* AI Image -- creates a placeholder on canvas */}
        <button
          type="button"
          title={t("AI 生成图片")}
          aria-label={t("AI 生成图片")}
          onClick={handleCreateImageGenerator}
          className={`flex items-center justify-center h-9 w-8 rounded-[10px] transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 outline-none ${
            activeGeneratorId
              ? "bg-foreground/[0.08] text-foreground"
              : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"
          }`}
        >
          <Sparkles className="size-[16px]" />
        </button>

        {/* AI Video -- creates a placeholder on canvas */}
        <button
          type="button"
          title={t("AI 生成视频")}
          aria-label={t("AI 生成视频")}
          onClick={handleCreateVideoGenerator}
          className={`flex items-center justify-center h-9 w-8 rounded-[10px] transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 outline-none ${
            activeVideoGenId
              ? "bg-foreground/[0.08] text-foreground"
              : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"
          }`}
        >
          <Video className="size-[16px]" />
        </button>

        <div className="my-1 h-px w-7 rounded-full bg-foreground/25" />

        {/* 主体库 / 整套出图 / 演示稿 / 动态分镜 —— 这四个是「弹窗式流程」，
            不是画笔。和画图工具平铺在一列里，用户会以为每个都是一支笔（反馈
            「很多工具没什么实用性」）。收进「更多」，工具条只留高频道具。 */}
        <div className="relative">
          <button
            type="button"
            title={t("更多生成")}
            aria-label={t("更多生成")}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex items-center justify-center h-9 w-8 rounded-[10px] transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 outline-none ${
              moreOpen
                ? "bg-foreground/[0.08] text-foreground"
                : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"
            }`}
          >
            <MoreHorizontal className="size-[16px]" />
          </button>
          {moreOpen && (
            <div className="absolute left-10 top-0 z-40 w-44 rounded-xl border border-border bg-card p-1 shadow-card">
              {[
                { icon: Layers, label: t("主体库"), onSelect: () => setShowSubjectLibrary(true) },
                { icon: LayoutGrid, label: t("整套出图"), onSelect: () => setShowBatchDialog(true) },
                { icon: Presentation, label: t("演示稿（Pitch Deck）"), onSelect: () => setShowDeckDialog(true) },
                { icon: Clapperboard, label: t("动态分镜"), onSelect: () => setShowStoryboardDialog(true) },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    setMoreOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left text-[13px] text-foreground/75 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                >
                  <item.icon className="size-[15px]" />
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Image Generator Panel -- floats below the selected placeholder */}
      {activeGeneratorId && generatorData && generatorBounds && (
        <ImageGeneratorPanel
          elementId={activeGeneratorId}
          elementBounds={generatorBounds}
          data={generatorData}
          excalidrawApi={excalidrawApi}
          accessToken={accessToken}
          canvasScrollZoom={canvasScrollZoom}
          onClose={handleCloseGenerator}
        />
      )}

      {/* Video Generator Panel -- floats below the selected placeholder */}
      {activeVideoGenId && videoGenData && videoGenBounds && (
        <VideoGeneratorPanel
          elementId={activeVideoGenId}
          elementBounds={videoGenBounds}
          data={videoGenData}
          excalidrawApi={excalidrawApi}
          accessToken={accessToken}
          canvasScrollZoom={canvasScrollZoom}
          onClose={handleCloseVideoGenerator}
        />
      )}

      {/* Video Player Panel -- floats when a completed video element is selected */}
      {activeVideoPlayerId && videoPlayerData && videoPlayerBounds && (
        <VideoPlayerPanel
          elementId={activeVideoPlayerId}
          elementBounds={videoPlayerBounds}
          videoUrl={videoPlayerData.videoUrl}
          mimeType={videoPlayerData.mimeType}
          {...(videoPlayerData.durationSeconds != null
            ? { durationSeconds: videoPlayerData.durationSeconds }
            : {})}
          {...(videoPlayerData.title != null
            ? { title: videoPlayerData.title }
            : {})}
          canvasScrollZoom={canvasScrollZoom}
          onClose={handleCloseVideoPlayer}
        />
      )}

      {/* Image edit trigger (圈选重绘 / 扩图 / 存为主体) -- floats below a selected image */}
      {activeEditImageId && editImageBounds && !editTarget && (
        <ImageEditTrigger
          bounds={editImageBounds}
          canvasScrollZoom={canvasScrollZoom}
          accessToken={accessToken}
          excalidrawApi={excalidrawApi}
          sourceId={activeEditImageId}
          onEdit={() => {
            const el = excalidrawApi
              ?.getSceneElements?.()
              .find((e: any) => e.id === activeEditImageId);
            if (el && (el as any).fileId) {
              setEditTarget({
                id: el.id as string,
                fileId: (el as any).fileId as string,
                x: el.x as number,
                y: el.y as number,
                width: el.width as number,
                height: el.height as number,
              });
            }
          }}
        />
      )}

      {/* Image edit modal (圈选重绘 / 扩图) */}
      {editTarget && excalidrawApi && (
        <ImageEditModal
          sourceElement={editTarget}
          excalidrawApi={excalidrawApi}
          accessToken={accessToken}
          onClose={() => setEditTarget(null)}
        />
      )}

      {/* P1: Subject library dialog */}
      {showSubjectLibrary && excalidrawApi && (
        <SubjectLibraryDialog
          accessToken={accessToken}
          excalidrawApi={excalidrawApi}
          onClose={() => setShowSubjectLibrary(false)}
        />
      )}

      {/* P2: Storyboard dialog */}
      {showStoryboardDialog && excalidrawApi && (
        <StoryboardDialog
          accessToken={accessToken}
          excalidrawApi={excalidrawApi}
          onClose={() => setShowStoryboardDialog(false)}
        />
      )}

      {/* P2: Pitch Deck dialog */}
      {showDeckDialog && excalidrawApi && (
        <PitchDeckDialog
          accessToken={accessToken}
          excalidrawApi={excalidrawApi}
          onClose={() => setShowDeckDialog(false)}
        />
      )}

      {/* P1: Batch generate dialog */}
      {showBatchDialog && excalidrawApi && (
        <BatchGenerateDialog
          accessToken={accessToken}
          excalidrawApi={excalidrawApi}
          onClose={() => setShowBatchDialog(false)}
        />
      )}

      {/* Shimmer overlays for generating elements */}
      {generatingElements.length > 0 &&
        createPortal(
          generatingElements.map((el) => (
            <GeneratingOverlay key={el.id} {...el} />
          )),
          document.body,
        )}
    </>
  );
}
