"use client";

import dynamic from "next/dynamic";
import { readSelectedElements } from "../../lib/excalidraw-selection";

import { useRouter, useSearchParams } from "next/navigation";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import type { ImageArtifact, VideoArtifact } from "@loomic/shared";

import { CanvasBottomBar } from "../../components/canvas-bottom-bar";

import type { CanvasSelectedElement } from "../../components/canvas-editor";

import { CanvasEditor } from "../../components/canvas-editor";
import { CanvasCommentsPanel } from "../../components/canvas/canvas-comments-panel";
import { CanvasPublishButton } from "../../components/canvas/canvas-publish-button";
import { CanvasHistoryPanel } from "../../components/canvas/canvas-history-panel";
import { type CanvasHistory, createHistory } from "../../lib/canvas-history";

import { CanvasEmptyHint } from "../../components/canvas-empty-hint";

import type { CanvasImageItem } from "../../components/canvas-image-picker";

import { type ReviewFix, reviewCanvas } from "../../lib/canvas-review";

import { CanvasReviewPanel } from "../../components/canvas-review-panel";

import {
  type CanvasBrief,
  CanvasSharePanel,
} from "../../components/canvas-share-panel";

import { ResearchReportsPanel } from "../../components/research-reports-panel";

import { CanvasLineagePanel } from "../../components/canvas-lineage-panel";

import { CreditHeaderButton } from "../../components/credits/credit-header-button";

import { EditableProjectName } from "../../components/editable-project-name";

import { LoadingScreen } from "../../components/loading-screen";

import { ThemeToggle } from "../../components/theme-toggle";

import { useCanvasVersionPoll } from "../../hooks/use-canvas-version-poll";

import { useJobFallbackPolling } from "../../hooks/use-job-fallback-polling";

import { useWebSocket } from "../../hooks/use-websocket";

import { useAuth } from "../../lib/auth-context";

import {
  insertImageOnCanvas,
  insertVideoOnCanvas,
} from "../../lib/canvas-elements";

import { exportCanvasAsPdf } from "../../lib/pdf-export";
import {
  ApiAuthError,
  type CanvasComment,
  createCanvasComment,
  fetchCanvas,
  fetchProject,
  listCanvasComments,
  ocrCanvasElement,
  resolveCanvasComment,
  warmOcrLanguage,
} from "../../lib/server-api";

import { useLocale } from "@/lib/i18n";
import { CanvaImportPanel } from "../../components/canva-import-panel";
import { exportCanvasImagesAsZip } from "../../lib/batch-export";
import { ensureCanvasFonts } from "../../lib/canvas-fonts";
import {
  SIZE_PRESETS,
  computeCropForAspect,
  layoutDerivedPosition,
} from "../../lib/derive-sizes";
import { randomId } from "../../lib/random-id";
import {
  exportCanvasPptx,
  exportCanvasPsd,
  exportCanvasPsdBatch,
  traceCanvasElement,
} from "../../lib/server-api";
import { exportCanvasAsSvg } from "../../lib/svg-export";

// The canvas route used to ship everything above the fold: chat sidebar, files and

// layers panels, the logo menu, the style picker. None of them are needed to put a

// drawing surface on screen, so they load after the canvas does.

const ChatSidebar = dynamic(
  () =>
    import("../../components/chat-sidebar").then((m) => ({
      default: m.ChatSidebar,
    })),

  { ssr: false },
);

const CanvasFilesPanel = dynamic(
  () =>
    import("../../components/canvas-files-panel").then((m) => ({
      default: m.CanvasFilesPanel,
    })),

  { ssr: false },
);

const CanvasLayersPanel = dynamic(
  () =>
    import("../../components/canvas-layers-panel").then((m) => ({
      default: m.CanvasLayersPanel,
    })),

  { ssr: false },
);

const CanvasLogoMenu = dynamic(
  () =>
    import("../../components/canvas-logo-menu").then((m) => ({
      default: m.CanvasLogoMenu,
    })),

  { ssr: false },
);

const BrandKitSelector = dynamic(
  () =>
    import("../../components/brand-kit-selector").then((m) => ({
      default: m.BrandKitSelector,
    })),

  { ssr: false },
);

const ProjectStyleButton = dynamic(
  () =>
    import("../../components/project-style-button").then((m) => ({
      default: m.ProjectStyleButton,
    })),

  { ssr: false },
);

function CanvasPageContent() {
  const { t } = useLocale();

  const searchParams = useSearchParams();

  const canvasId = searchParams.get("id");

  const initialSessionId = searchParams.get("session") ?? undefined;

  // Capture prompt once — router.replace will strip it from URL, but the

  // value must survive for the auto-send effect in ChatSidebar.

  const [initialPrompt] = useState(
    () => searchParams.get("prompt") ?? undefined,
  );

  const { user, session, loading: authLoading, signOut } = useAuth();

  const router = useRouter();

  const [canvasData, setCanvasData] = useState<{
    id: string;

    name: string;

    projectId: string;

    content: {
      elements: Record<string, unknown>[];

      appState: Record<string, unknown>;

      files: Record<string, Record<string, unknown>>;
    };
  } | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [pageLoading, setPageLoading] = useState(true);

  // The loading screen used to be the only possible outcome of a stall:

  // no timeout on auth, no message, no way out. After this many seconds

  // show what is actually missing instead of spinning forever.

  const [stalled, setStalled] = useState(false);

  const stalledRef = useRef(false);

  // Default chat open on desktop, closed on mobile/tablet to avoid blocking canvas

  const [chatOpen, setChatOpen] = useState(() => {
    if (typeof window === "undefined") return true;

    return window.innerWidth >= 1024;
  });

  const [layersOpen, setLayersOpen] = useState(false);

  const [filesOpen, setFilesOpen] = useState(false);

  const [brandKitId, setBrandKitId] = useState<string | null>(null);

  const [projectName, setProjectName] = useState("Untitled");

  const [selectedCanvasElements, setSelectedCanvasElements] = useState<
    CanvasSelectedElement[]
  >([]);

  const excalidrawApiRef = useRef<any>(null);

  const [excalidrawApi, setExcalidrawApi] = useState<any>(null);

  // 撤销 / 重做 / 版本历史共用一份快照栈（与 CanvasEditor 里 push 的是同一个实例）
  const canvasHistoryRef = useRef<CanvasHistory>(createHistory({ max: 60 }));
  const [, setHistoryTick] = useState(0);
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  // 批注：自用视角的"给自己留话"，和分享面板的团队评审无关
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CanvasComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const applyingHistoryRef = useRef(false);
  const bumpHistory = useCallback(() => setHistoryTick((n) => n + 1), []);
  /** 把某一格快照写回画布。applyingHistoryRef 在 editor 那侧防回环。 */

  const applyHistorySnapshot = useCallback(
    (snapshot: { elements: readonly unknown[] } | null) => {
      if (!snapshot || !excalidrawApi?.updateScene) return;
      // 置位期间 editor 的 onChange 不入栈，否则一次撤销会立刻被当成新编辑压回去
      applyingHistoryRef.current = true;
      excalidrawApi.updateScene({
        elements: snapshot.elements as never,
        captureUpdate: "IMMEDIATELY",
      });
      // updateScene 派发的 onChange 是异步的，下一帧再放开
      requestAnimationFrame(() => {
        applyingHistoryRef.current = false;
      });
      bumpHistory();
    },
    [excalidrawApi, bumpHistory],
  );
  const handleUndo = useCallback(() => {
    applyHistorySnapshot(canvasHistoryRef.current.undo());
  }, [applyHistorySnapshot]);
  const handleRedo = useCallback(() => {
    applyHistorySnapshot(canvasHistoryRef.current.redo());
  }, [applyHistorySnapshot]);

  const [reviewOpen, setReviewOpen] = useState(false);

  const [shareOpen, setShareOpen] = useState(false);

  const [lineageOpen, setLineageOpen] = useState(false);
  /** 工具栏默认收起，避免十几个按钮压在作品上 */
  const [toolsOpen, setToolsOpen] = useState(false);

  const [brief, setBrief] = useState<CanvasBrief>({});

  const signOutRef = useRef(signOut);

  signOutRef.current = signOut;

  const routerRef = useRef(router);

  routerRef.current = router;

  // Stable callbacks for panel toggles to prevent re-renders of child components

  const handleOpenChat = useCallback(() => setChatOpen(true), []);

  const handleToggleChat = useCallback(() => setChatOpen((v) => !v), []);

  const handleToggleLayers = useCallback(() => {
    setLayersOpen((v) => !v);

    setFilesOpen(false);
  }, []);

  const handleToggleFiles = useCallback(() => {
    setFilesOpen((v) => !v);

    setLayersOpen(false);
  }, []);

  const handleCloseLayers = useCallback(() => setLayersOpen(false), []);

  const handleCloseFiles = useCallback(() => setFilesOpen(false), []);

  const accessToken = session?.access_token;

  const accessTokenRef = useRef(accessToken);

  accessTokenRef.current = accessToken;

  const getToken = useCallback(() => accessTokenRef.current ?? null, []);

  /**
   * 批注是"打开面板才拉"的：一个人用画布时绝大多数时间不看批注，
   * 每次进画布都请求一次纯属浪费。放进 effect 里按需加载。
   */
  const loadComments = useCallback(async () => {
    const token = accessTokenRef.current;
    if (!token || !canvasId) return;
    setCommentsLoading(true);
    try {
      setComments(await listCanvasComments(token, canvasId));
    } catch (error) {
      console.error("[canvas] load comments failed:", error);
    } finally {
      setCommentsLoading(false);
    }
  }, [canvasId]);

  const handleAddComment = useCallback(
    async (body: string) => {
      const token = accessTokenRef.current;
      if (!token || !canvasId) return;
      // 先用返回值做乐观插入，再以服务端为准 —— 失败时把这条撤掉
      const created = await createCanvasComment(token, canvasId, { body });
      setComments((prev) => [...prev, created]);
    },
    [canvasId],
  );

  const handleResolveComment = useCallback(
    async (commentId: string) => {
      const token = accessTokenRef.current;
      if (!token || !canvasId) return;
      await resolveCanvasComment(token, canvasId, commentId);
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, resolved: true } : c)),
      );
    },
    [canvasId],
  );

  useEffect(() => {
    if (commentsOpen) void loadComments();
  }, [commentsOpen, loadComments]);

  // The auth context can flip loading=false a tick before the session token is

  // readable. Without this in the deps the load effect ran once, hit

  // `if (!token) return`, and never ran again — an endless loading screen.

  const hasToken = Boolean(accessToken);

  const ws = useWebSocket(getToken);

  const handleApiReady = useCallback((api: any) => {
    excalidrawApiRef.current = api;

    setExcalidrawApi(api);
  }, []);

  // Stable by design: the review panel calls these inside an effect, so new

  // identities on every render would re-run the scan forever. They read the

  // Excalidraw API through a ref instead of through state.

  const getReviewElements = useCallback(() => {
    const api = excalidrawApiRef.current;

    return api?.getSceneElements?.() ?? [];
  }, []);

  const getReviewBackground = useCallback(() => {
    const api = excalidrawApiRef.current;

    return api?.getAppState?.()?.viewBackgroundColor ?? "#FFFFFF";
  }, []);

  const focusReviewElements = useCallback((ids: string[]) => {
    const api = excalidrawApiRef.current;

    if (!api || ids.length === 0) return;

    try {
      const selectedElementIds = Object.fromEntries(
        ids.map((id) => [id, true]),
      );

      api.updateScene?.({ appState: { selectedElementIds } });

      const elements = api.getSceneElements?.() ?? [];

      const chosen = elements.filter((element: { id: string }) =>
        ids.includes(element.id),
      );

      if (chosen.length > 0) {
        api.scrollToContent?.(chosen, { fitToViewport: true, animate: true });
      }
    } catch {
      // Excalidraw's API is not defensive; a failed scroll must not break the panel.
    }
  }, []);

  // Reviewer fixes are deterministic: apply straight to the scene, no model, and

  // Excalidraw's own undo history covers them.

  const applyReviewFix = useCallback((fix: ReviewFix) => {
    const api = excalidrawApiRef.current;

    if (!api) return;

    const targets = new Set(fix.elementIds);

    const current = api.getSceneElements?.() ?? [];

    const next = current

      .filter(
        (element: { id: string }) =>
          !(fix.kind === "delete" && targets.has(element.id)),
      )

      .map(
        (element: {
          id: string;
          x: number;
          y: number;
          width?: number;
          height?: number;
        }) => {
          if (!targets.has(element.id)) return element;

          if (fix.kind === "fontSize")
            return { ...element, fontSize: fix.value };

          if (fix.kind === "textColor")
            return { ...element, strokeColor: fix.color };

          if (fix.kind === "alignLeft") return { ...element, x: fix.value };

          if (fix.kind === "nudgeInside") {
            const width = element.width ?? 0;

            const height = element.height ?? 0;

            const minX = fix.board.left + fix.margin;

            const maxX = Math.max(minX, fix.board.right - fix.margin - width);

            const minY = fix.board.top + fix.margin;

            const maxY = Math.max(minY, fix.board.bottom - fix.margin - height);

            return {
              ...element,

              x: Math.min(Math.max(element.x, minX), maxX),

              y: Math.min(Math.max(element.y, minY), maxY),
            };
          }

          return element;
        },
      );

    api.updateScene?.({ elements: next });
  }, []);
  /**
   * 多尺寸派生：选中一张图，一键出各个投放比例。
   *
   * 纯几何变换（改 crop + 尺寸），不重新生成、不消耗积分、瞬时完成、可撤销 ——
   * 客户要的是同一张画面在不同尺寸下投放，不是五张不同的图。
   */
  const [deriveHint, setDeriveHint] = useState<string | null>(null);
  const showDeriveHint = useCallback((text: string) => {
    setDeriveHint(text);
    setTimeout(() => setDeriveHint(null), 2600);
  }, []);

  const handleDeriveSizes = useCallback(() => {
    const api = excalidrawApiRef.current;
    if (!api) return;
    // 选中项从 appState 读（画布 API 没有 getSelection）
    const selection = readSelectedElements<
      Record<string, unknown> & { id: string; type?: string }
    >(api);
    const sources = selection.filter(
      (el) =>
        el.type === "image" && !el.isDeleted && typeof el.fileId === "string",
    ) as Array<
      Record<string, unknown> & {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }
    >;

    if (sources.length === 0) {
      showDeriveHint("先在画布上选中一张图片，再点尺寸派生");
      return;
    }

    const scene = (api.getSceneElements?.() ?? []) as Record<string, unknown>[];
    const created: Record<string, unknown>[] = [];

    for (const source of sources) {
      const widths: number[] = [];
      SIZE_PRESETS.forEach((preset, index) => {
        const { crop, width, height } = computeCropForAspect(
          source.width,
          source.height,
          preset.ratio,
        );
        const pos = layoutDerivedPosition(source, widths, index);
        widths.push(width);
        created.push({
          ...source,
          id: randomId(),
          x: pos.x,
          y: pos.y,
          width,
          height,
          crop,
          angle: 0,
          version: 1,
          versionNonce: Math.floor(Math.random() * 2 ** 31),
          updated: Date.now(),
          groupIds: [],
          boundElements: null,
          customData: {
            ...((source.customData as Record<string, unknown> | undefined) ??
              {}),
            derivedFrom: source.id,
            derivedAspect: preset.id,
            source: "derived",
          },
        });
      });
    }

    api.updateScene({
      elements: [...scene, ...created] as never,
      captureUpdate: "IMMEDIATELY",
    });
    showDeriveHint(`已派生 ${created.length} 个尺寸（不消耗积分）`);
  }, [showDeriveHint]);

  /**
   * 导出 SVG。矢量元素是真矢量，图片以 base64 内嵌（Excalidraw 的导出语义）。
   * 会明确告诉用户这图里有几张位图 —— 否则他以为整张都能无损放大。
   */

  /**
   * 批量导出：选中的图打包成 zip；没有选中就导出画布上全部图片。
   * 跳过空占位/生成中/已删除，同一文件只打一次 —— 客户要的是「把这批图发我」。
   */
  const [exporting, setExporting] = useState(false);
  const [psdExporting, setPsdExporting] = useState(false);
  const [pptxExporting, setPptxExporting] = useState(false);
  const [psdBatchExporting, setPsdBatchExporting] = useState(false);
  // 体积 vs 兼容：ZIP 压缩能小一半，但 ag-psd 文档说部分软件读不了 —— 让用户自己选
  const [psdCompress, setPsdCompress] = useState(false);
  // 文字转曲：默认开。SVG 的 <text> 不嵌字体，客户机器上没这字体就换字，刀模机直接吞掉整段。
  const [svgOutline, setSvgOutline] = useState(true);
  const [tracing, setTracing] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [ocrRunning, setOcrRunning] = useState(false);
  // 中文必须带 chi_sim：只跑 eng 的话，中文稿一个字都出不来
  const [ocrLang, setOcrLang] = useState<"chi_sim+eng" | "eng">("chi_sim+eng");
  const [cutoutRunning, setCutoutRunning] = useState(false);
  // 去背的视觉进度：null 表示没有在跑
  const [cutoutProgress, setCutoutProgress] = useState<{
    label: string;
    percent: number | null;
  } | null>(null);
  const [canvaOpen, setCanvaOpen] = useState(false);

  /**
   * 描摹：把选中的那张图转成 SVG 路径。
   * 只对 logo / 字标 / 图标有意义 —— 照片转出来是色块马赛克，这不是参数问题，是方法本身的边界。
   */
  const handleTrace = useCallback(async () => {
    const token = accessTokenRef.current;
    if (!token || !canvasId) return;
    const api = excalidrawApiRef.current;
    const selected = api
      ? readSelectedElements<{ id: string; type?: string }>(api)
      : [];
    const image = selected.find((el) => el.type === "image");
    if (!image) {
      showDeriveHint("先选中一张图片再描摹");
      return;
    }
    setTracing(true);
    try {
      const result = await traceCanvasElement(token, canvasId, {
        elementId: image.id,
        maxColors: 12,
      });
      const url = URL.createObjectURL(
        new Blob([result.svg], { type: "image/svg+xml;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `look-trace-${new Date().toISOString().slice(0, 10)}.svg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      // 判据是"路径碎不碎"：logo 几百条以内，照片能到上千条
      showDeriveHint(
        result.paths > 400
          ? `已描摹：${result.paths} 段路径、${result.colors} 种颜色、${Math.round(result.bytes / 1024)}KB —— 路径这么多说明这张不是 logo 而是照片，导出来的是一堆色块，不适合拿去印刷`
          : `已描摹成 SVG：${result.paths} 段路径、${result.colors} 种颜色、${Math.round(result.bytes / 1024)}KB`,
      );
    } catch (err) {
      console.warn("[canvas] trace failed:", err);
      showDeriveHint("描摹失败，换一张边缘更干净的图试试");
    } finally {
      setTracing(false);
    }
  }, [canvasId, showDeriveHint]);

  /**
   * 中文识别包 20MB 左右：页面闲着的时候就先下，别等用户点按钮才开始。
   * 下载失败不影响功能，点按钮时还会再试一次。
   */
  useEffect(() => {
    const token = accessTokenRef.current;
    if (!token) return;
    const timer = setTimeout(() => {
      void warmOcrLanguage(token, ocrLang).catch(() => undefined);
    }, 4_000);
    return () => clearTimeout(timer);
  }, [ocrLang]);

  /** 导出 PDF：一个元素一页，A4 竖版，宽图自动转横版。客户最后要的就是这个。 */
  const handlePdfExport = useCallback(async () => {
    const api = excalidrawApiRef.current;
    if (!api) return;
    setPdfExporting(true);
    try {
      const result = await exportCanvasAsPdf(api as never, {
        fileNamePrefix: projectName || "look-canvas",
      });
      if (result.pages === 0) {
        showDeriveHint(
          "没有可导出的内容：先选中要导出的元素，或者把内容放到画布上",
        );
        return;
      }
      showDeriveHint(
        `已导出 PDF：${result.pages} 页、${Math.round(result.bytes / 1024)}KB` +
          (result.skipped > 0
            ? `（${result.skipped} 个元素渲染失败已跳过）`
            : ""),
      );
    } catch (error) {
      console.warn("[canvas] pdf export failed:", error);
      showDeriveHint("导出 PDF 失败，请重试");
    } finally {
      setPdfExporting(false);
    }
  }, [projectName, showDeriveHint]);

  /**
   * 文字提取：把图上的字抠成可编辑文字层，压在原图位置上。
   * 只加图层不动原图 —— 客户要的是「能改字」，不是「换一张图」。
   */
  const handleOcrExtract = useCallback(async () => {
    const token = accessTokenRef.current;
    const api = excalidrawApiRef.current;
    if (!token || !canvasId || !api) return;
    const selected = readSelectedElements<
      Record<string, unknown> & {
        id: string;
        type?: string;
        fileId?: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }
    >(api);
    const image = selected.find((el) => el.type === "image");
    if (!image) {
      showDeriveHint("先选中一张带文字的图片，再提取文字");
      return;
    }
    setOcrRunning(true);
    try {
      const result = await ocrCanvasElement(token, canvasId, {
        elementId: image.id,
        lang: ocrLang,
        eraseText: true,
      });
      if (!result.kept) {
        showDeriveHint("这张图上没识别出文字，换一张更清晰、字更大的图再试");
        return;
      }
      const naturalW = result.width || image.width;
      const naturalH = result.height || image.height;
      const scaleX = image.width / naturalW;
      const scaleY = image.height / naturalH;
      const { convertToExcalidrawElements } = await import(
        "@excalidraw/excalidraw"
      );
      const skeletons = result.lines.map((line) => {
        const w = Math.max(12, (line.bbox.x1 - line.bbox.x0) * scaleX);
        const h = Math.max(10, (line.bbox.y1 - line.bbox.y0) * scaleY);
        return {
          type: "text" as const,
          x: image.x + line.bbox.x0 * scaleX,
          y: image.y + line.bbox.y0 * scaleY,
          width: w,
          height: h,
          text: line.text,
          fontSize: Math.max(8, Math.round(h * 1.02)),
          textAlign: "left" as const,
          verticalAlign: "top" as const,
          customData: {
            source: "ocr",
            fromElementId: image.id,
            confidence: Math.round(line.confidence),
          },
        };
      });
      const created = convertToExcalidrawElements(skeletons as never);

      // 原图上那行字还印着的话，用户改文字就会「两套内容」。
      // 所以把底图换成擦掉字的版本：元素本身不动，只换它引用的图。
      let scene = (api.getSceneElements?.() ?? []) as Record<string, unknown>[];
      let eraseQuality = result.eraseQuality;
      if (result.cleanedImage?.startsWith("data:image/")) {
        const cleanedFileId = randomId();
        api.addFiles?.([
          {
            id: cleanedFileId,
            dataURL: result.cleanedImage,
            mimeType: "image/png",
            created: Date.now(),
            lastRetrieved: Date.now(),
          },
        ] as never);
        scene = scene.map((el) =>
          el.id === image.id
            ? {
                ...el,
                fileId: cleanedFileId,
                customData: {
                  ...((el.customData as Record<string, unknown> | undefined) ??
                    {}),
                  originalFileId: image.fileId,
                  textErased: true,
                  eraseQuality,
                },
              }
            : el,
        );
      } else {
        eraseQuality = undefined;
      }

      api.updateScene({
        elements: [...scene, ...(created as never[])],
        captureUpdate: "IMMEDIATELY",
      });

      const qualityNote =
        eraseQuality === "rough"
          ? "，但这张底色不匀，擦过的地方可能留痕（Ctrl+Z 可撤回）"
          : eraseQuality === "clean"
            ? "，底图上的字已擦干净"
            : "";
      showDeriveHint(
        `已提取 ${created.length} 行文字，可编辑文字层压在原图上${qualityNote}`,
      );
    } catch (error) {
      console.warn("[canvas] ocr failed:", error);
      showDeriveHint("文字提取失败，换一张更清晰的图再试");
    } finally {
      setOcrRunning(false);
    }
  }, [canvasId, ocrLang, showDeriveHint]);

  /**
   * 去背：浏览器里跑模型（WASM），不依赖服务端。
   * 结果作为新图片元素放在原图右边 —— 原图留着，对比着看才有意义。
   */
  const handleRemoveBackground = useCallback(async () => {
    const api = excalidrawApiRef.current;
    if (!api) return;
    const selected = readSelectedElements<
      Record<string, unknown> & { id: string; type?: string; fileId?: string }
    >(api);
    const image = selected.find((el) => el.type === "image") as
      | (Record<string, unknown> & {
          id: string;
          fileId?: string;
          x: number;
          y: number;
          width: number;
          height: number;
        })
      | undefined;
    if (!image?.fileId) {
      showDeriveHint("先选中一张图，再去背");
      return;
    }
    const files = (api.getFiles?.() ?? {}) as Record<
      string,
      { dataURL?: string } | undefined
    >;
    const source = files[image.fileId]?.dataURL;
    if (!source?.startsWith("data:")) {
      showDeriveHint("这张图没有可处理的像素数据");
      return;
    }
    setCutoutRunning(true);
    try {
      // 走 worker：模型跑在后台线程，主线程不能卡死
      const cut = await runCutoutInWorker(
        await (await fetch(source)).blob(),
        (label, percent) => setCutoutProgress({ label, percent }),
      );
      const dataURL = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read_cutout_failed"));
        reader.readAsDataURL(cut);
      });
      const fileId = randomId();
      api.addFiles?.([
        {
          id: fileId,
          dataURL,
          mimeType: "image/png",
          created: Date.now(),
          lastRetrieved: Date.now(),
        },
      ] as never);
      const created = {
        ...image,
        id: randomId(),
        fileId,
        x: image.x + image.width + 40,
        y: image.y,
        version: 1,
        versionNonce: Math.floor(Math.random() * 2 ** 31),
        updated: Date.now(),
        groupIds: [],
        boundElements: null,
        customData: {
          ...((image.customData as Record<string, unknown> | undefined) ?? {}),
          source: "cutout",
          fromElementId: image.id,
        },
      };
      api.updateScene({
        elements: [
          ...((api.getSceneElements?.() ?? []) as never[]),
          created as never,
        ],
        captureUpdate: "IMMEDIATELY",
      });
      showDeriveHint("已去背，透明底新图放在原图右边（原图保留，方便对比）");
    } catch (error) {
      console.warn("[canvas] remove background failed:", error);
      showDeriveHint(
        "去背失败：第一次用要下载模型，网络不通或内存不足都会失败，稍后重试",
      );
    } finally {
      setCutoutRunning(false);
      setCutoutProgress(null);
    }
  }, [showDeriveHint]);

  const handleSvgExport = useCallback(async () => {
    const api = excalidrawApiRef.current;
    if (!api) return;
    try {
      const result = await exportCanvasAsSvg(api, {
        fileNamePrefix: projectName || "look-canvas",
      });
      if (result.bytes === 0) {
        showDeriveHint("画布是空的，没有可导出的内容");
        return;
      }
      const parts = [`${result.vectorCount} 个矢量`];
      if (result.imageCount > 0)
        parts.push(`${result.imageCount} 张位图（内嵌，不会变矢量）`);
      if (result.outlinedText > 0)
        parts.push(`${result.outlinedText} 段文字已转曲`);
      if (result.keptText > 0) {
        // 转曲失败必须如实报：字体取不到 ≠ 没风险，这些文字在客户那儿仍会换字/丢字
        parts.push(
          `⚠ ${result.keptText} 段文字没转成功（字体 ${result.keptFonts.join("、")} 取不到），仍是文字`,
        );
      }
      showDeriveHint(`已导出 SVG：${parts.join(" · ")}`);
    } catch (err) {
      console.warn("[canvas] svg export failed:", err);
      showDeriveHint("SVG 导出失败，请重试");
    }
  }, [projectName, showDeriveHint, svgOutline]);

  /**
   * 分层 PSD 导出。文字是真文字层，图片是独立图层，同一次生成的在同一个组里。
   * 点了会明确报数：几个文字层、几个图片层、几个元素没进去（矢量形状在 PSD 里没有等价语义）。
   */

  const handlePsdExport = useCallback(async () => {
    const token = accessTokenRef.current;
    if (!token || !canvasId) return;
    setPsdExporting(true);
    try {
      const result = await exportCanvasPsd(token, canvasId, {
        compress: psdCompress,
      });
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `look-${new Date().toISOString().slice(0, 10)}.psd`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const parts = [
        `${result.textLayers} 个文字层`,
        `${result.imageLayers} 个图片层`,
      ];
      if (result.shapeLayers > 0)
        parts.push(`${result.shapeLayers} 个形状层（矢量路径，可改节点）`);
      if (result.skipped > 0)
        parts.push(
          `${result.skipped} 个矢量元素未包含（PSD 无等价可编辑语义）`,
        );
      if (result.missingImages > 0)
        parts.push(`${result.missingImages} 张图取字节失败`);
      showDeriveHint(`已导出 PSD：${parts.join(" · ")}`);
    } catch (err) {
      console.warn("[canvas] psd export failed:", err);
      showDeriveHint("PSD 导出失败，请重试");
    } finally {
      setPsdExporting(false);
    }
  }, [canvasId, psdCompress, showDeriveHint]);

  /**
   * 导出 PPTX：客户拿到的是能自己改字的幻灯片，不是一张图。
   * 提示里报文字层数，让他知道「改字不用回来找你」成立到什么程度。
   */
  const handlePptxExport = useCallback(async () => {
    const token = accessTokenRef.current;
    if (!token || !canvasId) return;
    setPptxExporting(true);
    try {
      const result = await exportCanvasPptx(token, canvasId);
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `look-${new Date().toISOString().slice(0, 10)}.pptx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const parts = [`${result.textLayers} 个可编辑文字层`];
      if (result.imageLayers > 0) parts.push(`${result.imageLayers} 张图`);
      if (result.shapeLayers > 0) parts.push(`${result.shapeLayers} 个形状`);
      const skippedTotal = Object.values(result.skipped).reduce(
        (a, b) => a + b,
        0,
      );
      if (skippedTotal > 0)
        parts.push(`${skippedTotal} 个元素未包含（PPTX 无等价可编辑语义）`);
      showDeriveHint(`已导出 PPTX：${parts.join(" · ")}`);
    } catch (err) {
      console.warn("[canvas] pptx export failed:", err);
      showDeriveHint("PPTX 导出失败，请重试");
    } finally {
      setPptxExporting(false);
    }
  }, [canvasId, showDeriveHint]);

  /** 整套 PSD：每张图一个独立 PSD（尺寸等于该图本身），打包 zip 下载 */
  const handlePsdBatch = useCallback(async () => {
    const token = accessTokenRef.current;
    if (!token || !canvasId) return;
    setPsdBatchExporting(true);
    try {
      const result = await exportCanvasPsdBatch(token, canvasId, {
        compress: psdCompress,
      });
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `look-psd-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showDeriveHint(
        result.skipped > 0
          ? `已打包 ${result.fileCount} 个 PSD（${result.skipped} 张跳过：生成中或取字节失败）`
          : `已打包 ${result.fileCount} 个 PSD`,
      );
    } catch (err) {
      console.warn("[canvas] psd batch export failed:", err);
      showDeriveHint("整套 PSD 导出失败，请重试");
    } finally {
      setPsdBatchExporting(false);
    }
  }, [canvasId, psdCompress, showDeriveHint]);
  const handleBatchExport = useCallback(async () => {
    const api = excalidrawApiRef.current;
    if (!api || exporting) return;
    setExporting(true);
    try {
      const result = await exportCanvasImagesAsZip(api, {
        fileNamePrefix: projectName || "look-canvas",
      });
      if (result.count === 0) {
        showDeriveHint("画布上还没有可导出的图片");
      } else {
        showDeriveHint(
          `已打包 ${result.count} 张（${Math.round(result.bytes / 1024)} KB）`,
        );
      }
    } catch (err) {
      console.warn("[canvas] batch export failed:", err);
      showDeriveHint("导出失败，请重试");
    } finally {
      setExporting(false);
    }
  }, [exporting, projectName, showDeriveHint]);

  const handleImageGenerated = useCallback((artifact: ImageArtifact) => {
    const api = excalidrawApiRef.current;

    if (!api) return;

    // Provenance: whatever is selected on the canvas is treated as the

    // source of this generated image (TapNow-style lineage links).

    let sourceIds: string[] = [];

    try {
      sourceIds = readSelectedElements<{ id: string }>(api).map(
        (el: any) => el.id as string,
      );
    } catch {
      /* selection may be unavailable mid-teardown */
    }

    insertImageOnCanvas(api, artifact, sourceIds).catch((err) => {
      console.warn("Failed to insert image on canvas:", err);
    });
  }, []);

  const handleVideoGenerated = useCallback((artifact: VideoArtifact) => {
    const api = excalidrawApiRef.current;

    if (!api) return;

    insertVideoOnCanvas(api, artifact).catch((err) => {
      console.warn("Failed to insert video on canvas:", err);
    });
  }, []);
  /**
   * 静默巡检：后台按固定节奏跑一次确定性检查，只在有问题时把数量挂到「巡检」按钮上。
   *
   * 对标 Lovart 的「后台静默、只给建议、确认才改」：不弹窗、不打断、不改任何东西。
   * 规则本身是纯函数（字号/对比度/出血/遮挡），不花模型钱，所以可以放心定时跑。
   * 正在编辑（5 秒内有过本地改动）就跳过这一轮 —— 用户拖东西的时候报"元素被遮挡"没有意义。
   */
  const [reviewIssueCount, setReviewIssueCount] = useState(0);
  const briefRef = useRef(brief);
  briefRef.current = brief;

  // 画布字体：先注入再渲染，中文才不会一台电脑一个样
  useEffect(() => {
    ensureCanvasFonts();
  }, []);

  useEffect(() => {
    if (!excalidrawApi) return;
    const runReview = () => {
      if (reviewOpen) return; // 面板开着时它自己在扫，不要抢
      if (Date.now() - lastLocalEditAt.current < 5000) return;
      try {
        const elements = (excalidrawApi.getSceneElements?.() ?? []) as never[];
        const background =
          excalidrawApi.getAppState?.()?.viewBackgroundColor ?? "#FFFFFF";
        const issues = reviewCanvas(
          elements,
          background,
          briefRef.current as never,
        );
        setReviewIssueCount(issues.length);
      } catch {
        // 巡检失败绝不影响画布：它只是个提示
      }
    };
    const timer = setInterval(runReview, 20_000);
    const firstRun = setTimeout(runReview, 6_000);
    return () => {
      clearInterval(timer);
      clearTimeout(firstRun);
    };
  }, [excalidrawApi, reviewOpen]);

  // 本地编辑时间戳：用来避免版本轮询把正在进行的编辑覆盖掉

  const lastLocalEditAt = useRef(0);

  // Must be defined BEFORE useJobFallbackPolling which references it

  const handleCanvasSync = useCallback(async () => {
    const api = excalidrawApiRef.current;

    const token = accessTokenRef.current;

    if (!api || !token || !canvasData) return;

    // 自己的自动保存也会让 updated_at 变化，轮询分不清"别人写的"和"我刚保存的"，

    // 于是每 5 秒就可能把 1.5 秒前的快照整场景写回来，冲掉正在拖拽/打字的内容。

    // 本地刚编辑过就先不回灌，等用户停手。

    // 注意：这里以前有一句 6 秒静默就直接 return。它对"整场景替换"是必要的，
    // 但改了增量合并之后，它只会造成"生成完的图落不到画布上"，所以不再拦。

    try {
      const { canvas } = await fetchCanvas(token, canvasData.id);

      const elements = canvas.content.elements ?? [];

      const files = (canvas.content as Record<string, unknown>).files as
        | Record<
            string,
            { id: string; dataURL: string; mimeType: string; created: number }
          >
        | undefined;

      // Sync files into Excalidraw. Files that were extracted to Storage come

      // back as `storageUrl` with no dataURL (that is the whole point — a canvas

      // with one photo used to arrive as 5MB of base64); Excalidraw only reads

      // `dataURL`, and it is just an image src, so the public URL goes there.

      if (files && Object.keys(files).length > 0) {
        const usable = Object.values(files)

          .map((f) => {
            const file = f as {
              storageUrl?: string;

              dataURL?: string;
            } & Record<string, unknown>;

            const src = file.dataURL ?? file.storageUrl;

            return src ? { ...file, dataURL: src } : null;
          })

          .filter((f): f is NonNullable<typeof f> => f !== null);

        // 只补画布上还没有的文件。无条件 addFiles 会在每次同步都派发 onChange，
        // 于是「保存 → updated_at 变 → 轮询 → 再 addFiles」自激成 5 秒一次的写库循环，
        // 结果是 agent 刚写进库的修改，下一拍就被本地旧场景整片覆盖回去。
        const existingFiles = ((api as { getFiles?: () => Record<string, unknown> })
          .getFiles?.() ?? {}) as Record<string, unknown>;
        const missingFiles = usable.filter((f) => {
          const id = (f as { id?: string }).id ?? "";
          return id !== "" && !existingFiles[id];
        });
        if (missingFiles.length > 0) api.addFiles(missingFiles as never);
      }

      // 增量合并：缺的元素补进去，已有的按 version 取新的。
      //
      // 只补「缺的」曾经让 agent 的 move / update_text / update_style 永远不显示——
      // 这三个动作改的都是已有元素，前端按 id 判定「画布上有了」就跳过，
      // 库里变了、画布不动（工具却回 ✓ 已完成）。
      // 但整场景 updateScene 又会把用户正在拖 / 正在打字的内容冲掉。
      // 折中：逐元素比 version，服务端更新才替换；本地刚编辑过的元素 version 更大，
      // 自然保留本地版本，不会被打断。
      type SceneEl = { id: string; version?: number } & Record<string, unknown>;
      const currentElements = (api.getSceneElements?.() ?? []) as SceneEl[];
      const serverElements = (elements as SceneEl[]).filter(
        (el) => el && typeof el.id === "string",
      );
      const serverById = new Map(serverElements.map((el) => [el.id, el]));
      let changed = false;
      const merged = currentElements.map((local) => {
        const remote = serverById.get(local.id);
        if (!remote) return local;
        if (Number(remote.version ?? 0) > Number(local.version ?? 0)) {
          changed = true;
          return remote;
        }
        return local;
      });
      const existingIds = new Set(currentElements.map((el) => el.id));
      const missing = serverElements.filter((el) => !existingIds.has(el.id));
      if (missing.length > 0) changed = true;
      if (changed) {
        api.updateScene({
          elements: [...merged, ...missing] as never,
          captureUpdate: "IMMEDIATELY",
        });
      }
    } catch (err) {
      console.warn("Failed to sync canvas:", err);
    }
  }, [canvasData]);

  // Fallback polling for timed-out generation jobs.

  // When the agent's tool times out but the worker eventually succeeds,

  // the backend will have already inserted the element into the canvas.

  // This hook detects completion and triggers a canvas re-fetch.

  const { checkForTimedOutJobs } = useJobFallbackPolling({
    accessTokenRef,

    onJobSucceeded: useCallback(
      (_jobId: string, _jobType: string) => {
        // Element was inserted by backend — just refresh the canvas

        handleCanvasSync();
      },

      [handleCanvasSync],
    ),
  });

  // 兜底监听：agent / worker 直接写库后，前端靠版本号发现变化。

  // canvas.sync 只在 run 流式期间到达，流结束后落库的图不会通知到任何标签页。

  useCanvasVersionPoll({
    canvasId: canvasData?.id,

    accessToken,

    onChanged: handleCanvasSync,
  });

  const handleSessionChange = useCallback(
    (sessionId: string) => {
      if (!canvasId) return;

      // Update URL: set session param, remove prompt param to prevent re-send on refresh

      routerRef.current.replace(`/canvas?id=${canvasId}&session=${sessionId}`);
    },

    [canvasId],
  );

  const handleRequestCanvasImages = useCallback((): CanvasImageItem[] => {
    const api = excalidrawApiRef.current;

    if (!api) return [];

    const elements: any[] = api.getSceneElements() ?? [];

    const files: Record<string, any> = api.getFiles() ?? {};

    let idx = 0;

    return elements

      .filter((el: any) => el.type === "image" && !el.isDeleted && el.fileId)

      .map((el: any) => {
        idx++;

        const file = files[el.fileId];

        const dataURL = file?.dataURL ?? "";

        const title =
          el.customData?.title || el.customData?.label || `Image ${idx}`;

        return {
          kind: "canvas-image",

          id: el.id,

          name: title,

          thumbnailUrl: dataURL,

          assetId: el.id,

          url: dataURL,

          mimeType: file?.mimeType ?? "image/png",
        };
      });
  }, []);

  // Only re-fetch when canvasId changes or on initial auth resolution.

  // Token refreshes (e.g. tab switch back) should NOT trigger a reload —

  // we depend on user.id (stable string) instead of the user object ref.

  const userId = user?.id;

  useEffect(() => {
    if (!authLoading && !pageLoading) return;

    const timer = setTimeout(() => {
      stalledRef.current = true;

      setStalled(true);
    }, 12_000);

    return () => clearTimeout(timer);
  }, [authLoading, pageLoading]);

  useEffect(() => {
    if (authLoading) return;

    if (!userId) {
      // A session that never resolved (hung refresh) also lands here. Let the

      // watchdog surface it rather than silently bouncing to /login.

      if (!stalledRef.current) routerRef.current.replace("/login");

      return;
    }

    const token = accessTokenRef.current;

    if (!canvasId || !token) return;

    setPageLoading(true);

    // A request that never settles used to leave the spinner up forever;

    // 20s is past any honest cold start, so fail loudly instead.

    const withTimeout = Promise.race([
      fetchCanvas(token, canvasId),

      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("canvas_load_timeout")), 20_000),
      ),
    ]);

    withTimeout

      .then((data) => {
        const c = data.canvas;

        setCanvasData({
          id: c.id,

          name: c.name,

          projectId: c.projectId,

          content: {
            elements: c.content.elements ?? [],

            appState: c.content.appState ?? {},

            files: (c.content as any).files ?? {},
          },
        });

        setPageLoading(false);

        // Fetch project to get brand_kit_id and name

        fetchProject(token, c.projectId)

          .then((projectData) => {
            setBrandKitId(projectData.project.brand_kit_id);

            setProjectName(projectData.project.name ?? "Untitled");
          })

          .catch((err) =>
            console.warn("Failed to fetch project for brand kit:", err),
          );
      })

      .catch((err) => {
        if (err instanceof ApiAuthError) {
          signOutRef.current().then(() => routerRef.current.replace("/login"));

          return;
        }

        const detail = err instanceof Error ? err.message : String(err);

        setError(
          detail === "canvas_load_timeout"
            ? "读取画布超时（服务端 20 秒未返回）。"
            : `读取画布失败：${detail}`,
        );

        setPageLoading(false);
      });

    // Intentionally omitting accessTokenRef (stable ref) and signOutRef/routerRef

    // (ref wrappers) from deps — only re-run when auth resolves, user changes, or

    // canvasId changes. Token refresh (e.g. tab switch) must NOT trigger a reload.

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, userId, canvasId, hasToken]);

  if (!canvasId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-muted-foreground">{t("没有指定画布")}</p>
        <button
          type="button"
          onClick={() => router.push("/projects")}
          className="text-sm text-foreground underline underline-offset-4 hover:opacity-70"
        >
          {t("返回项目列表")}
        </button>
      </div>
    );
  }

  if ((authLoading || pageLoading) && stalled) {
    const stage = authLoading
      ? "登录状态（/api/viewer 未返回）"
      : "画布数据（/api/canvases 未返回）";

    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-base font-medium">加载停在了：{stage}</p>

        <div className="space-y-1 text-sm text-muted-foreground">
          <p>画布 ID：{canvasId ?? "（缺失）"}</p>

          <p>登录 token：{hasToken ? "已就绪" : "未就绪"}</p>

          <p>{t("已等待超过 12 秒")}</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-[10px] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            {t("重新加载")}
          </button>

          <button
            type="button"
            onClick={() => {
              setStalled(false);

              setPageLoading(false);
            }}
            className="rounded-[10px] border px-4 py-2 text-sm font-medium"
          >
            {t("先以空白画布进入")}
          </button>
        </div>
      </div>
    );
  }

  if (authLoading || pageLoading) {
    return <LoadingScreen />;
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-destructive">{error}</p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-[10px] border px-4 py-2 text-sm font-medium"
        >
          {t("重新加载")}
        </button>
      </div>
    );
  }

  // 不要用 return null 兜底：token 失效时用户看到的是一片空白，控制台也没有任何报错。
  if (!accessToken) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-muted-foreground">
          {t("登录已过期，请重新登录后继续。")}
        </p>
        <button
          type="button"
          className="rounded-md border border-border px-4 py-2 text-sm hover:bg-accent"
          onClick={() => router.replace("/login")}
        >
          {t("重新登录")}
        </button>
      </div>
    );
  }
  if (!canvasData) return null;

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      {/* 左列 = 顶栏 + 工具条 + 画布，全部在正常文档流里。
          之前这里是 absolute top-3 left-3 z-20 的浮层，无论展开与否都盖在画布上，
          用户连着两轮反馈"工具栏挡住作品"——浮层这个形态本身就是错的，改成占位后
          画布自己让出高度，任何位置都不会再被挡。 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-card/80 py-2 pl-3 pr-[86px] backdrop-blur sm:pr-3">
          {/* pr-[86px] 是给 ChatSidebar 那个 absolute right-3 的「对话」按钮让位：
              390 宽下它占了 x=310~378，而 header 的「工具」按钮排在 293~341，
              两者重叠 31px，"工具"点不到。加右内边距让 flex 提前换行。 */}
          {/* 画布是全屏路由，之前没有任何常规返回入口：只有「读取失败」的错误态
              才给了一个按钮。第一次进来的人只能靠浏览器后退，所以补在顶栏最前。 */}
          <button
            type="button"
            onClick={() => router.push("/projects")}
            className="flex h-9 items-center gap-1 rounded-[10px] px-2 text-[13px] text-muted-foreground transition-colors hover:bg-accent/15 hover:text-foreground"
            aria-label={t("返回项目列表")}
            title={t("返回项目列表")}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M9.5 3.5 5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="hidden sm:inline">{t("项目")}</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/home")}
            className="flex h-9 items-center rounded-[10px] px-2 text-[13px] text-muted-foreground transition-colors hover:bg-accent/15 hover:text-foreground"
            aria-label={t("首页")}
            title={t("首页")}
          >
            {t("首页")}
          </button>
          <span className="mx-1 h-4 w-px bg-border/70" aria-hidden="true" />
          <CanvasLogoMenu
            accessToken={accessToken}
            projectId={canvasData.projectId}
            canvasId={canvasData.id}
            excalidrawApi={excalidrawApi}
          />

          <EditableProjectName
            accessToken={accessToken}
            projectId={canvasData.projectId}
            initialName={projectName}
          />

          {/* On phones these two drop to their own row: side by side with the

            logo menu they ran under the theme/credits cluster, and taps at the

            "风格" button landed on a control from the other group. */}

          {/* 工具栏默认收起：十几个按钮排成一行会把作品压住。
            点「工具」展开成一块可换行的浮动面板，关掉就只剩 logo / 项目名 / 工具。 */}
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            aria-pressed={toolsOpen}
            aria-expanded={toolsOpen}
            title={t("展开或收起画布工具")}
            className={`flex h-9 items-center gap-1 rounded-[10px] border px-2.5 text-xs font-medium shadow-sm backdrop-blur transition-colors ${
              toolsOpen
                ? "border-foreground/30 bg-muted text-foreground"
                : "border-border bg-card/80 text-foreground/70 hover:text-foreground"
            }`}
          >
            {t("工具")}
          </button>

          {toolsOpen && (
            <div
              className="flex w-full flex-wrap items-center gap-2 rounded-[10px] border border-border/60 bg-background/60 p-1.5"
              role="toolbar"
              aria-label={t("画布工具")}
            >
              <BrandKitSelector
                accessToken={accessToken}
                projectId={canvasData.projectId}
                currentBrandKitId={brandKitId}
                onBrandKitChange={(kitId) => setBrandKitId(kitId)}
              />

              <ProjectStyleButton
                accessToken={accessToken}
                projectId={canvasData.projectId}
              />

              <button
                type="button"
                onClick={() => setReviewOpen((v) => !v)}
                aria-pressed={reviewOpen}
                title={t("检查字号、对比度、出血与遮挡")}
                className={`flex h-9 items-center rounded-[10px] border px-2.5 text-xs font-medium shadow-sm backdrop-blur transition-colors ${
                  reviewOpen
                    ? "border-foreground/30 bg-muted text-foreground"
                    : "border-border bg-card/80 text-foreground/70 hover:text-foreground"
                }`}
              >
                {t("巡检")}
                {reviewIssueCount > 0 ? ` ${reviewIssueCount}` : ""}
              </button>

              <button
                type="button"
                onClick={() => setShareOpen((v) => !v)}
                aria-pressed={shareOpen}
                title={t("生成甲方可见链接、收评论、写项目要求")}
                className={`flex h-9 items-center rounded-[10px] border px-2.5 text-xs font-medium shadow-sm backdrop-blur transition-colors ${
                  shareOpen
                    ? "border-foreground/30 bg-muted text-foreground"
                    : "border-border bg-card/80 text-foreground/70 hover:text-foreground"
                }`}
              >
                {t("分享")}
              </button>

              <button
                type="button"
                onClick={() => setLineageOpen((v) => !v)}
                aria-pressed={lineageOpen}
                title={t("查看生成来源、版本与父子关系")}
                className={`flex h-9 items-center rounded-[10px] border px-2.5 text-xs font-medium shadow-sm backdrop-blur transition-colors ${
                  lineageOpen
                    ? "border-foreground/30 bg-muted text-foreground"
                    : "border-border bg-card/80 text-foreground/70 hover:text-foreground"
                }`}
              >
                {t("来源")}
              </button>
              <button
                type="button"
                onClick={handleDeriveSizes}
                title={t(
                  "把选中的图片一键派生为 1:1 / 4:5 / 3:4 / 16:9 / 9:16（不消耗积分）",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground"
              >
                {t("派生尺寸")}
              </button>
              <button
                type="button"
                onClick={() => void handleBatchExport()}
                disabled={exporting}
                title={t("把画布上的图片打包成 zip 下载（跳过空白与生成中）")}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {exporting ? t("打包中…") : t("批量导出")}
              </button>
              <button
                type="button"
                onClick={() => void handleSvgExport()}
                title={t(
                  "导出 SVG：矢量元素无损，图片以 base64 内嵌；文字默认转曲，不依赖对方字体",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground"
              >
                {t("导出 SVG")}
              </button>
              <label
                className="flex h-9 cursor-pointer items-center gap-1 rounded-[10px] border border-border bg-card/80 px-2 text-xs text-foreground/70"
                title={t(
                  "转曲后客户不需要装字体，刀模机也能用；取消勾选则保留可编辑文字",
                )}
              >
                <input
                  type="checkbox"
                  checked={svgOutline}
                  onChange={(event) => setSvgOutline(event.target.checked)}
                  className="h-3 w-3"
                />
                {t("转曲")}
              </label>
              <button
                type="button"
                onClick={() => void handleTrace()}
                disabled={tracing}
                title={t(
                  "把选中的图片描摹成 SVG 路径：适合 logo/字标/图标，照片会变成色块马赛克",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {tracing ? t("描摹中…") : t("描摹")}
              </button>
              <button
                type="button"
                onClick={() => setCanvaOpen(true)}
                title={t("从可画导入：挑一个可画设计，直接出分层 PSD")}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground"
              >
                {t("可画")}
              </button>
              <button
                type="button"
                onClick={() => void handlePsdExport()}
                disabled={psdExporting}
                title={t(
                  "导出分层 PSD：文字是可编辑文字层，图片各自独立，生成组单独成组",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {psdExporting ? t("导出中…") : t("导出 PSD")}
              </button>
              <button
                type="button"
                onClick={() => void handlePptxExport()}
                disabled={pptxExporting}
                title={t(
                  "导出 PPTX：文字是真文本层，客户在 PowerPoint / WPS 里能自己改字",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {pptxExporting ? t("导出中…") : t("导出 PPTX")}
              </button>
              <label
                className="flex h-9 cursor-pointer items-center gap-1 rounded-[10px] border border-border bg-card/80 px-2 text-xs text-foreground/70"
                title={t("压缩后体积约小一半，但部分旧软件可能打不开 PSD")}
              >
                <input
                  type="checkbox"
                  checked={psdCompress}
                  onChange={(event) => setPsdCompress(event.target.checked)}
                  className="h-3 w-3"
                />
                {t("压缩")}
              </label>
              <button
                type="button"
                onClick={() => void handlePdfExport()}
                disabled={pdfExporting}
                title={t(
                  "导出 PDF：一个元素一页，A4 竖版，宽图自动转横版；提案和作品集直接发这个",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {pdfExporting ? t("导出中…") : t("导出 PDF")}
              </button>
              <select
                value={ocrLang}
                onChange={(event) =>
                  setOcrLang(event.target.value as "chi_sim+eng" | "eng")
                }
                title={t("识别语言：中英混合最常用；纯英文更快，不用下中文包")}
                className="h-9 rounded-[10px] border border-border bg-card/80 px-1 text-xs text-foreground/70"
              >
                <option value="chi_sim+eng">{t("中英")}</option>
                <option value="eng">{t("英文")}</option>
              </select>
              <button
                type="button"
                onClick={() => void handleOcrExtract()}
                disabled={ocrRunning}
                title={t(
                  "文字提取：把选中图片上的字识成可编辑文字层，原图不动（英文最准）",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {ocrRunning ? t("识别中…") : t("文字提取")}
              </button>
              <button
                type="button"
                onClick={() => void handleRemoveBackground()}
                disabled={cutoutRunning}
                title={t(
                  "去背：在浏览器里本地跑模型，透明底新图放在原图右边（首次要下模型）",
                )}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {cutoutRunning ? t("去背中…") : t("去背")}
              </button>
              <button
                type="button"
                onClick={() => void handlePsdBatch()}
                disabled={psdBatchExporting}
                title={t("每张图导成一个独立 PSD，打包成 zip")}
                className="flex h-9 items-center rounded-[10px] border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground/70 shadow-sm backdrop-blur transition-colors hover:text-foreground disabled:opacity-50"
              >
                {psdBatchExporting ? t("打包中…") : t("整套 PSD")}
              </button>
              {deriveHint && (
                <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                  {deriveHint}
                </span>
              )}
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />

            <CreditHeaderButton />
          </div>
        </div>

        {/* 画布本体：顶栏和工具条都在流里占好了高度，这里只剩画布
          （原先右上角的主题/积分按钮已并进顶栏，画布上方不再有浮层） */}

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {shareOpen && (
            <CanvasSharePanel
              canvasId={canvasData.id}
              accessToken={accessToken ?? ""}
              onClose={() => setShareOpen(false)}
              onBriefSaved={setBrief}
            />
          )}

          <ResearchReportsPanel
            accessToken={accessToken}
            projectId={canvasData.projectId}
          />

          <CanvasLineagePanel
            api={excalidrawApi}
            open={lineageOpen}
            onClose={() => setLineageOpen(false)}
          />

          <CanvasReviewPanel
            brief={brief}
            open={reviewOpen}
            onClose={() => setReviewOpen(false)}
            getElements={getReviewElements}
            getBackground={getReviewBackground}
            onFocusElements={focusReviewElements}
            onApplyFix={applyReviewFix}
          />

          <CanvasEditor
            key={canvasData.id}
            onLocalEdit={() => {
              lastLocalEditAt.current = Date.now();
            }}
            canvasId={canvasData.id}
            projectId={canvasData.projectId}
            accessToken={accessToken}
            initialContent={canvasData.content}
            onApiReady={handleApiReady}
            ws={ws}
            leftPanelOpen={layersOpen || filesOpen}
            onSelectionChange={setSelectedCanvasElements}
            history={canvasHistoryRef.current}
            onHistoryChange={bumpHistory}
            applyingHistoryRef={applyingHistoryRef}
          />

          <CanvasEmptyHint
            excalidrawApi={excalidrawApi}
            onOpenChat={handleOpenChat}
          />

          <CanvasBottomBar
            excalidrawApi={excalidrawApi}
            layersOpen={layersOpen}
            onToggleLayers={handleToggleLayers}
            filesOpen={filesOpen}
            onToggleFiles={handleToggleFiles}
            leftPanelOpen={layersOpen || filesOpen}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={canvasHistoryRef.current.canUndo}
            canRedo={canvasHistoryRef.current.canRedo}
            historySize={canvasHistoryRef.current.size}
            historyIndex={canvasHistoryRef.current.index}
            onOpenHistory={() => setHistoryPanelOpen(true)}
            commentsOpen={commentsOpen}
            openCommentCount={comments.filter((c) => !c.resolved).length}
            onOpenComments={() => setCommentsOpen((v) => !v)}
          />

          <CanvasCommentsPanel
            open={commentsOpen}
            onClose={() => setCommentsOpen(false)}
            comments={comments}
            loading={commentsLoading}
            onAdd={handleAddComment}
            onResolve={handleResolveComment}
          />

          <CanvasPublishButton
            excalidrawApi={excalidrawApi}
            canvasName={projectName}
          />

          <CanvasHistoryPanel
            open={historyPanelOpen}
            onClose={() => setHistoryPanelOpen(false)}
            history={canvasHistoryRef.current}
            onRestore={(index) => {
              applyHistorySnapshot(canvasHistoryRef.current.goto(index));
            }}
          />

          <CanvasLayersPanel
            excalidrawApi={excalidrawApi}
            open={layersOpen}
            onClose={handleCloseLayers}
          />

          <CanvasFilesPanel
            excalidrawApi={excalidrawApi}
            open={filesOpen}
            onClose={handleCloseFiles}
          />
        </div>
      </div>

      <ChatSidebar
        accessToken={accessToken}
        canvasId={canvasData.id}
        open={chatOpen}
        onToggle={handleToggleChat}
        onImageGenerated={handleImageGenerated}
        onVideoGenerated={handleVideoGenerated}
        onCanvasSync={handleCanvasSync}
        onStreamEvent={checkForTimedOutJobs}
        initialPrompt={initialPrompt}
        initialSessionId={initialSessionId}
        onSessionChange={handleSessionChange}
        onRequestCanvasImages={handleRequestCanvasImages}
        currentBrandKitId={brandKitId}
        ws={ws}
        selectedCanvasElements={selectedCanvasElements}
      />

      {cutoutProgress ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-40 w-[300px] -translate-x-1/2 rounded-2xl border border-border bg-card/95 p-4 shadow-xl backdrop-blur">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">{cutoutProgress.label}</span>
            <span className="tabular-nums text-foreground/60">
              {cutoutProgress.percent === null
                ? ""
                : `${Math.min(100, Math.round(cutoutProgress.percent))}%`}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full bg-foreground/70 ${
                cutoutProgress.percent === null
                  ? "w-1/3 animate-pulse"
                  : "transition-all duration-300"
              }`}
              style={
                cutoutProgress.percent === null
                  ? undefined
                  : { width: `${Math.min(100, cutoutProgress.percent)}%` }
              }
            />
          </div>
          <p className="mt-2 text-xs text-foreground/45">
            {t("首次运行要先下模型，之后是秒级")}
          </p>
        </div>
      ) : null}

      <CanvaImportPanel
        open={canvaOpen}
        onClose={() => setCanvaOpen(false)}
        accessToken={() => accessTokenRef.current}
        canvasId={canvasId}
        canvasTitle={projectName}
        onDone={(message) => showDeriveHint(message)}
      />
    </div>
  );
}

export default function CanvasPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <CanvasPageContent />
    </Suspense>
  );
}

/**
 * 去背跑在专门的 worker 里：模型下载和 ONNX 会话都在后台线程，
 * 页面顶多转个圈，不会整个卡住点不动。
 */
async function runCutoutInWorker(
  source: Blob,
  onProgress?: (label: string, percent: number | null) => void,
): Promise<Blob> {
  const worker = new Worker(
    new URL("../../lib/cutout.worker.ts", import.meta.url),
  );
  const buffer = await source.arrayBuffer();
  try {
    return await new Promise<Blob>((resolve, reject) => {
      let lastPercent = -10;
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data as {
          type: string;
          key?: string;
          current?: number;
          total?: number;
          buffer?: ArrayBuffer;
          message?: string;
        };
        if (data.type === "progress") {
          const total = data.total ?? 0;
          const current = data.current ?? 0;
          // key 里带 fetch/compute：下载模型和算图分开说，用户才知道卡在哪一步
          const downloading = String(data.key ?? "").includes("fetch");
          // 下载到 100% 之后就只剩算图了，别让用户以为还在下载
          const stillFetching =
            downloading && (data.current ?? 0) < (data.total ?? 0);
          const label = stillFetching
            ? "正在下载去背模型…"
            : "正在计算透明通道…";
          if (total > 0) {
            const percent = Math.floor((current / total) * 100);
            if (percent - lastPercent >= 5) {
              lastPercent = percent;
              onProgress?.(label, percent);
            }
          } else {
            onProgress?.(label, null);
          }
        } else if (data.type === "done" && data.buffer) {
          resolve(new Blob([data.buffer], { type: "image/png" }));
        } else if (data.type === "error") {
          reject(new Error(data.message ?? "cutout_failed"));
        }
      };
      worker.onerror = (event) =>
        reject(new Error(event.message || "cutout_worker_error"));
      worker.postMessage(
        { id: "cutout", buffer, mimeType: source.type || "image/png" },
        [buffer],
      );
    });
  } finally {
    worker.terminate();
  }
}
