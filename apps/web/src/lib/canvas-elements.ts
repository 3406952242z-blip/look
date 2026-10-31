import type { ImageArtifact, VideoArtifact } from "@loomic/shared";

import { getServerBaseUrl } from "./env";

/** Video file extensions recognized for inline playback on canvas. */
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".ogg", ".mov"];

/**
 * Check if a URL points to a video file based on extension or customData hint.
 * Used by canvas-editor (renderEmbeddable) and canvas-tool-menu (selection detection).
 */
export function isVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    // Strip query params/hash for extension check
    const pathname = new URL(url, "https://placeholder").pathname.toLowerCase();
    return VIDEO_EXTENSIONS.some((ext) => pathname.endsWith(ext));
  } catch {
    // Fallback: raw string check
    const lower = url.toLowerCase();
    return VIDEO_EXTENSIONS.some((ext) => lower.includes(ext));
  }
}

/**
 * Scale dimensions to fit within maxSize while preserving aspect ratio.
 */
export function scaleToFit(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number } {
  if (width <= maxSize && height <= maxSize) {
    return { width, height };
  }
  const ratio = Math.min(maxSize / width, maxSize / height);
  return {
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
  };
}

/**
 * Compute the center of the current Excalidraw viewport.
 */
export function getViewportCenter(appState: {
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
  zoom: { value: number };
}): { x: number; y: number } {
  const zoom = appState.zoom?.value ?? 1;
  return {
    x: -appState.scrollX + appState.width / (2 * zoom),
    y: -appState.scrollY + appState.height / (2 * zoom),
  };
}

/**
 * Create an Excalidraw image element with all required fields.
 */
export function createExcalidrawImageElement(opts: {
  fileId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title?: string;
  source?: "generated" | "uploaded";
  storageUrl?: string;
  sourceElementIds?: string[];
  model?: string;
  prompt?: string;
  runId?: string;
  sessionId?: string;
  parentElementIds?: string[];
  createdAt?: string;
}): Record<string, unknown> {
  const element: Record<string, unknown> = {
    type: "image",
    id: generateId(),
    x: opts.x,
    y: opts.y,
    width: opts.width,
    height: opts.height,
    angle: 0,
    fileId: opts.fileId,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    roundness: null,
    boundElements: null,
    frameId: null,
    index: null,
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    updated: Date.now(),
    link: null,
    locked: false,
    status: "saved",
    scale: [1, 1],
    crop: null,
  };
  if (
    opts.title ||
    opts.source ||
    opts.storageUrl ||
    opts.sourceElementIds ||
    opts.model ||
    opts.prompt ||
    opts.runId ||
    opts.sessionId ||
    opts.parentElementIds?.length ||
    opts.createdAt
  ) {
    element.customData = {
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.source ? { source: opts.source } : {}),
      ...(opts.storageUrl ? { storageUrl: opts.storageUrl } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(opts.sourceElementIds && opts.sourceElementIds.length > 0
        ? { sourceElementIds: opts.sourceElementIds }
        : {}),
      loomic: {
        source: opts.source ?? "generated",
        ...(opts.model ? { model: opts.model } : {}),
        ...(opts.prompt ? { prompt: opts.prompt } : {}),
        ...(opts.runId ? { runId: opts.runId } : {}),
        ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
        ...(opts.parentElementIds?.length
          ? { parentElementIds: opts.parentElementIds }
          : {}),
        ...(opts.createdAt
          ? { createdAt: opts.createdAt }
          : { createdAt: new Date().toISOString() }),
      },
    };
  }
  return element;
}

/**
 * Fetch an image URL and convert it to a data URL string.
 * Routes through the server proxy to bypass browser CORS restrictions.
 */
/** Decode a data URL to its true pixel dimensions (null if undecodable). */
export function measureImage(
  dataURL: string,
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      );
    img.onerror = () => resolve(null);
    img.src = dataURL;
  });
}

export async function fetchAsDataURL(url: string): Promise<string> {
  const proxyUrl = `${getServerBaseUrl()}/api/proxy-image?url=${encodeURIComponent(url)}`;

  const response = await fetch(proxyUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.status}`);
  }
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(new Error("Failed to convert image to data URL"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Insert an image artifact onto the Excalidraw canvas.
 */
export async function insertImageOnCanvas(
  api: {
    addFiles: (
      files: { id: any; dataURL: any; mimeType: string; created: number }[],
    ) => void;
    getSceneElements: () => readonly any[];
    getAppState: () => any;
    updateScene: (scene: {
      elements: any[];
      captureUpdate?: string;
    }) => void;
  },
  artifact: ImageArtifact,
  sourceElementIds?: string[],
): Promise<void> {
  const dataURL = await fetchAsDataURL(artifact.url);
  const fileId = generateId();

  api.addFiles([
    {
      id: fileId as any,
      dataURL: dataURL as any,
      mimeType: artifact.mimeType,
      created: Date.now(),
    },
  ]);

  // Artifact width/height can be a stale default (e.g. 512x512) that does
  // not match the real pixels. Excalidraw stretches the bitmap to the
  // element box, so always re-measure the actual image and keep its ratio.
  let trueWidth = artifact.width;
  let trueHeight = artifact.height;
  try {
    const measured = await measureImage(dataURL);
    if (measured) {
      trueWidth = measured.width;
      trueHeight = measured.height;
    }
  } catch {
    /* keep artifact values as fallback */
  }

  let x: number;
  let y: number;
  let width: number;
  let height: number;

  // Lineage size inheritance: an image generated FROM another canvas image
  // keeps the source's on-canvas footprint (same visual size, own aspect
  // ratio fitted inside) and lands right beside it — so the pair reads as
  // parent/child instead of random rescaling.
  const lineageSource =
    sourceElementIds && sourceElementIds.length > 0
      ? api
          .getSceneElements()
          .find((el: any) => el.id === sourceElementIds[0] && !el.isDeleted)
      : undefined;

  if (lineageSource) {
    const k = Math.min(
      (lineageSource.width ?? 600) / trueWidth,
      (lineageSource.height ?? 600) / trueHeight,
    );
    width = Math.round(trueWidth * k);
    height = Math.round(trueHeight * k);
    const GAP = 48;
    x = (lineageSource.x ?? 0) + (lineageSource.width ?? 0) + GAP;
    y = (lineageSource.y ?? 0) + ((lineageSource.height ?? 0) - height) / 2;
  } else if (artifact.placement) {
    // Agent-controlled placement — fit inside the box, keep the true ratio
    const p = artifact.placement;
    const fit = scaleToFit(trueWidth, trueHeight, Math.max(p.width, p.height));
    if (fit.width > p.width || fit.height > p.height) {
      const ratio = Math.min(p.width / fit.width, p.height / fit.height);
      width = Math.round(fit.width * ratio);
      height = Math.round(fit.height * ratio);
    } else {
      width = fit.width;
      height = fit.height;
    }
    x = p.x + (p.width - width) / 2;
    y = p.y + (p.height - height) / 2;
  } else {
    // Smart auto-placement: viewport center if empty, next to elements if not
    const scaled = scaleToFit(trueWidth, trueHeight, 600);
    width = scaled.width;
    height = scaled.height;

    const elements = api.getSceneElements().filter((el: any) => !el.isDeleted);

    if (elements.length === 0) {
      // Empty canvas → viewport center
      const center = getViewportCenter(api.getAppState());
      x = center.x - width / 2;
      y = center.y - height / 2;
    } else {
      // Has elements → place to the right of the rightmost element with gap
      const GAP = 40;
      let maxRight = -Infinity;
      let rightEdgeY = 0;

      for (const el of elements) {
        const elRight = (el.x ?? 0) + (el.width ?? 0);
        if (elRight > maxRight) {
          maxRight = elRight;
          // Vertically align center of new image with center of rightmost element
          rightEdgeY = (el.y ?? 0) + (el.height ?? 0) / 2;
        }
      }

      x = maxRight + GAP;
      y = rightEdgeY - height / 2;
    }
  }

  const element = createExcalidrawImageElement({
    fileId,
    x,
    y,
    width,
    height,
    ...(artifact.title ? { title: artifact.title } : {}),
    ...(artifact.model ? { model: artifact.model } : {}),
    ...(artifact.prompt ? { prompt: artifact.prompt } : {}),
    ...(artifact.runId ? { runId: artifact.runId } : {}),
    ...(artifact.sessionId ? { sessionId: artifact.sessionId } : {}),
    ...(artifact.parentElementIds?.length || sourceElementIds?.length
      ? {
          parentElementIds: [
            ...new Set([
              ...(artifact.parentElementIds ?? []),
              ...(sourceElementIds ?? []),
            ]),
          ],
        }
      : {}),
    source: "generated",
    storageUrl: artifact.url,
  });

  api.updateScene({
    elements: [...api.getSceneElements(), element],
    captureUpdate: "IMMEDIATELY",
  });
}

/**
 * Insert a video artifact onto the Excalidraw canvas as an embeddable element.
 * Uses Excalidraw's native embeddable type with renderEmbeddable callback for inline playback.
 * No poster frame extraction needed -- the video plays directly on canvas.
 */
export async function insertVideoOnCanvas(
  api: {
    getSceneElements: () => readonly any[];
    getAppState: () => any;
    updateScene: (scene: {
      elements: any[];
      captureUpdate?: string;
    }) => void;
  },
  artifact: VideoArtifact,
): Promise<void> {
  // Dynamic import — excalidraw is client-only and cannot be imported at module level
  const { convertToExcalidrawElements } = await import(
    "@excalidraw/excalidraw"
  );

  let x: number;
  let y: number;
  let width: number;
  let height: number;

  if (artifact.placement) {
    x = artifact.placement.x;
    y = artifact.placement.y;
    width = artifact.placement.width;
    height = artifact.placement.height;
  } else {
    // Use 800px max for video elements (larger than images since video benefits from more screen area)
    const scaled = scaleToFit(artifact.width, artifact.height, 800);
    width = scaled.width;
    height = scaled.height;

    const elements = api.getSceneElements().filter((el: any) => !el.isDeleted);

    if (elements.length === 0) {
      // Empty canvas -- place at viewport center
      const center = getViewportCenter(api.getAppState());
      x = center.x - width / 2;
      y = center.y - height / 2;
    } else {
      // Has elements -- place to the right of the rightmost element with gap
      const GAP = 40;
      let maxRight = -Infinity;
      let rightEdgeY = 0;
      for (const el of elements) {
        const elRight = (el.x ?? 0) + (el.width ?? 0);
        if (elRight > maxRight) {
          maxRight = elRight;
          rightEdgeY = (el.y ?? 0) + (el.height ?? 0) / 2;
        }
      }
      x = maxRight + GAP;
      y = rightEdgeY - height / 2;
    }
  }

  const newElements = convertToExcalidrawElements([
    {
      type: "embeddable",
      link: artifact.url,
      x,
      y,
      width,
      height,
      customData: {
        isVideo: true,
        mimeType: artifact.mimeType,
        durationSeconds: artifact.durationSeconds,
        title: artifact.title?.slice(0, 60),
        prompt: artifact.title,
      },
    } as any, // ExcalidrawElementSkeleton includes IframeLikeElement but TS needs a nudge
  ]);

  const existing = api.getSceneElements();
  api.updateScene({
    elements: [...existing, ...newElements],
    captureUpdate: "IMMEDIATELY",
  });
}

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}
