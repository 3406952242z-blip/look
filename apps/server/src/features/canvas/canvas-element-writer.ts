// apps/server/src/features/canvas/canvas-element-writer.ts

import type { CanvasContent, Json } from "@loomic/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type CanvasElement = Record<string, unknown>;

type ImageInsertOpts = {
  canvasId: string;
  objectPath: string;       // Storage path for oss:// marker (already uploaded by worker)
  bucket?: string;          // Defaults to project-assets; brand assets use brand-kit-assets
  width: number;
  height: number;
  mimeType: string;
  title?: string;
  /**
   * Where this image came from: model, prompt, run id. Written into the element's
   * customData so "which run made this" survives on the canvas itself, instead of only
   * living in a job table nobody opens.
   */
  provenance?: {
    model?: string;
    prompt?: string;
    runId?: string;
    sessionId?: string;
    source?: string;
    parentElementIds?: string[];
    createdAt?: string;
  };
};

type VideoInsertOpts = {
  canvasId: string;
  signedUrl: string;        // Public URL for embeddable link
  width: number;
  height: number;
  mimeType: string;
  durationSeconds?: number;
  title?: string;
  prompt?: string;
};

type Placement = { x: number; y: number; width: number; height: number };

type InsertResult = { elementId: string };

// ---------------------------------------------------------------------------
// Placement calculation (ported from apps/web/src/lib/canvas-elements.ts)
// ---------------------------------------------------------------------------

function scaleToFit(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number } {
  if (width <= maxSize && height <= maxSize) return { width, height };
  const ratio = Math.min(maxSize / width, maxSize / height);
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

function calculateAutoPlacement(
  elements: CanvasElement[],
  assetWidth: number,
  assetHeight: number,
  maxSize: number,
  parentElementIds?: string[],
): Placement {
  const scaled = scaleToFit(assetWidth, assetHeight, maxSize);
  const visible = elements.filter((el) => !el.isDeleted);
  const parents = parentElementIds?.length
    ? visible.filter((el) => parentElementIds.includes(String(el.id)))
    : [];
  if (parents.length > 0) {
    const parent = parents.reduce((current, candidate) =>
      (Number(candidate.x) || 0) + (Number(candidate.width) || 0) >
      (Number(current.x) || 0) + (Number(current.width) || 0)
        ? candidate
        : current,
    );
    return {
      x: (Number(parent.x) || 0) + (Number(parent.width) || 0) + 48,
      y: (Number(parent.y) || 0) + ((Number(parent.height) || 0) - scaled.height) / 2,
      width: scaled.width,
      height: scaled.height,
    };
  }

  if (visible.length === 0) {
    // Empty canvas: center around origin
    return {
      x: -scaled.width / 2,
      y: -scaled.height / 2,
      width: scaled.width,
      height: scaled.height,
    };
  }

  // Place right of the rightmost element with 40px gap
  const GAP = 40;
  let maxRight = -Infinity;
  let rightEdgeY = 0;
  for (const el of visible) {
    const elRight = (Number(el.x) || 0) + (Number(el.width) || 0);
    if (elRight > maxRight) {
      maxRight = elRight;
      rightEdgeY = (Number(el.y) || 0) + (Number(el.height) || 0) / 2;
    }
  }
  return {
    x: maxRight + GAP,
    y: rightEdgeY - scaled.height / 2,
    width: scaled.width,
    height: scaled.height,
  };
}

// ---------------------------------------------------------------------------
// Element builders
// ---------------------------------------------------------------------------

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

function buildImageElement(
  fileId: string,
  placement: Placement,
  opts: ImageInsertOpts,
): CanvasElement {
  return {
    type: "image",
    id: generateId(),
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    angle: 0,
    fileId,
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
    customData: {
      ...(opts.title ? { title: opts.title } : {}),
      source: "generated" as const,
      ...(opts.provenance ? { loomic: { ...opts.provenance, createdAt: opts.provenance.createdAt ?? new Date().toISOString() } } : {}),
    },
  };
}

function buildVideoElement(
  placement: Placement,
  opts: VideoInsertOpts,
): CanvasElement {
  return {
    type: "embeddable",
    id: generateId(),
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    angle: 0,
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
    link: opts.signedUrl,
    locked: false,
    customData: {
      isVideo: true,
      mimeType: opts.mimeType,
      ...(opts.durationSeconds != null ? { durationSeconds: opts.durationSeconds } : {}),
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.prompt ? { prompt: opts.prompt } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Public API — Read-Modify-Write canvas content
// ---------------------------------------------------------------------------

const CANVAS_FILES_BUCKET = "project-assets";
// Keep generated images close to source resolution (1086x1448 etc.);
// the old 600px cap made canvas art look blurry vs the chat preview.
const IMAGE_MAX_SIZE = 2048;
const VIDEO_MAX_SIZE = 800;

/**
 * Insert an image element into a canvas. Reads current content, appends element
 * with auto-placement (or explicit placement), writes it back.
 *
 * The image file is already in Supabase Storage (uploaded by worker executor).
 * We download it and embed as base64 dataURL in the canvas files map so
 * Excalidraw can render it natively (consistent with frontend-inserted images).
 */
/**
 * 从任务结果的 signed_url 反推出对象所在的桶。
 *
 * 图片任务并不总落在同一个桶里：老任务在 project-assets，新的走 workspace-assets。
 * 插入时写死任何一个都会在另一批任务上抛 "Object not found"，所以桶跟着结果走。
 */
export function bucketFromSignedUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const match = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\//);
  return match?.[1];
}

export async function insertImageElement(
  client: { from: (table: string) => any; storage: { from: (bucket: string) => any } },
  opts: ImageInsertOpts,
  // Partial: models often send size without coordinates (or vice versa) —
  // any missing part is auto-located by calculateAutoPlacement below.
  explicitPlacement?: Partial<Placement>,
): Promise<InsertResult> {
  // 1. Download image from storage and convert to base64 dataURL
  const { data: blob, error: dlError } = await client
    .storage.from(opts.bucket ?? CANVAS_FILES_BUCKET)
    .download(opts.objectPath);

  if (dlError || !blob) {
    throw new Error(`Failed to download image from storage: ${dlError?.message ?? "no data"}`);
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  const base64 = buffer.toString("base64");
  const dataURL = `data:${opts.mimeType};base64,${base64}`;
  const bucket = opts.bucket ?? CANVAS_FILES_BUCKET;

  /**
   * 落库时优先放链接，不放 base64。
   *
   * 一张 50KB 的 jpeg 变成 70KB base64 塞进 canvases.content，整行读写都会变慢；实测这种
   * 更新会撞上 statement timeout（"canceling statement due to statement timeout"），
   * 任务成功而元素写不进去。客户端 handleCanvasSync 已经把 storageUrl 映射回 dataURL，
   * 所以这里存引用即可。
   */
  const publicUrl = (client.storage.from(bucket) as {
    getPublicUrl?: (path: string) => { data?: { publicUrl?: string } };
  }).getPublicUrl?.(opts.objectPath)?.data?.publicUrl;
  const fileRef = publicUrl ?? dataURL;

  // 2. Read canvas
  const { data, error } = await client
    .from("canvases")
    .select("content")
    .eq("id", opts.canvasId)
    .single();

  if (error || !data) {
    throw new Error(`Canvas not found: ${opts.canvasId}`);
  }

  const content = (data.content as CanvasContent) ?? { elements: [], appState: {} };
  const elements: CanvasElement[] = (content.elements as CanvasElement[]) ?? [];
  const files = ((content as any).files as Record<string, Record<string, unknown>>) ?? {};

  // 同一张图可能被插两次：agent 侧插入和 worker 兜底各来一遍，两边各自读到的都是
  // 旧快照，于是同一文件出现两个元素、坐标只差几个像素。这里在写之前按对象路径查一遍，
  // 已经引用这张图的元素直接返回，不再叠一个。
  const baseName = opts.objectPath.split("/").pop() ?? opts.objectPath;
  const existingFile = Object.entries(files).find(([, file]) => {
    const ref = String(
      (file as { storageUrl?: string; dataURL?: string })?.storageUrl ??
        (file as { dataURL?: string })?.dataURL ??
        "",
    );
    return ref.includes(opts.objectPath) || (baseName.length > 8 && ref.includes(baseName));
  });
  if (existingFile) {
    const [existingFileId] = existingFile;
    const existingElement = elements.find(
      (element) =>
        !element.isDeleted && String((element as { fileId?: string }).fileId) === existingFileId,
    );
    if (existingElement) {
      console.log(
        `[canvas-element-writer] 已存在，跳过插入 canvasId=${opts.canvasId} elementId=${existingElement.id}`,
      );
      return { elementId: String(existingElement.id) };
    }
  }

  // 3. Placement — merge: honor explicit width/height when given (models
  // frequently send size without coordinates), auto-locate the rest.
  const auto = calculateAutoPlacement(
    elements,
    explicitPlacement?.width ?? opts.width,
    explicitPlacement?.height ?? opts.height,
    IMAGE_MAX_SIZE,
    opts.provenance?.parentElementIds,
  );
  const hasCanvasParent = Boolean(
    opts.provenance?.parentElementIds?.some((id) =>
      elements.some((element) => !element.isDeleted && String(element.id) === id),
    ),
  );
  const placement: Placement = {
    x: hasCanvasParent ? auto.x : explicitPlacement?.x ?? auto.x,
    y: hasCanvasParent ? auto.y : explicitPlacement?.y ?? auto.y,
    width: explicitPlacement?.width ?? auto.width,
    height: explicitPlacement?.height ?? auto.height,
  };

  // 4. Build element + files entry with base64 dataURL
  const fileId = generateId();
  const element = buildImageElement(fileId, placement, opts);

  const updatedFiles = {
    ...files,
    [fileId]: {
      id: fileId,
      // 链接优先（见上）；Excalidraw 只在渲染时读 dataURL，客户端加载时会补回来。
      storageUrl: fileRef,
      mimeType: opts.mimeType,
      created: Date.now(),
    },
  };

  // 5. Write
  const updatedContent = {
    ...content,
    elements: [...elements, element],
    files: updatedFiles,
  };

  // 画布整行读改写，客户端每几秒也会自动保存一次，锁等待很容易撞上 statement
  // timeout；撞上时任务其实成功了，只是元素没落地。超时类错误重试几次即可。
  let writeError: { message: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await client
      .from("canvases")
      .update({ content: updatedContent as unknown as Json })
      .eq("id", opts.canvasId);
    writeError = error;
    if (!error) break;
    if (!/timeout|canceling statement|lock/i.test(error.message)) break;
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }

  if (writeError) {
    throw new Error(`Failed to write canvas: ${writeError.message}`);
  }

  console.log(`[canvas-element-writer] image inserted canvasId=${opts.canvasId} elementId=${element.id}`);
  return { elementId: element.id as string };
}

/**
 * Insert a video element into a canvas. Videos use Excalidraw's `embeddable`
 * type with a link URL — no files map entry needed.
 */
export async function insertVideoElement(
  client: { from: (table: string) => any; storage: { from: (bucket: string) => any } },
  opts: VideoInsertOpts,
  explicitPlacement?: Placement,
): Promise<InsertResult> {
  // 1. Read
  const { data, error } = await client
    .from("canvases")
    .select("content")
    .eq("id", opts.canvasId)
    .single();

  if (error || !data) {
    throw new Error(`Canvas not found: ${opts.canvasId}`);
  }

  const content = (data.content as CanvasContent) ?? { elements: [], appState: {} };
  const elements: CanvasElement[] = (content.elements as CanvasElement[]) ?? [];

  // 2. Placement
  const placement = explicitPlacement ?? calculateAutoPlacement(
    elements, opts.width, opts.height, VIDEO_MAX_SIZE,
  );

  // 3. Build element
  const element = buildVideoElement(placement, opts);

  // 4. Write
  const updatedContent = {
    ...content,
    elements: [...elements, element],
  };

  const { error: writeError } = await client
    .from("canvases")
    .update({ content: updatedContent as unknown as Json })
    .eq("id", opts.canvasId);

  if (writeError) {
    throw new Error(`Failed to write canvas: ${writeError.message}`);
  }

  console.log(`[canvas-element-writer] video inserted canvasId=${opts.canvasId} elementId=${element.id}`);
  return { elementId: element.id as string };
}
