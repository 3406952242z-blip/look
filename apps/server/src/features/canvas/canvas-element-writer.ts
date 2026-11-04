// apps/server/src/features/canvas/canvas-element-writer.ts

import type { CanvasContent, Json } from "@loomic/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type CanvasElement = Record<string, unknown>;

type ImageInsertOpts = {
  canvasId: string;
  objectPath: string; // Storage path for oss:// marker (already uploaded by worker)
  bucket?: string; // Defaults to project-assets; brand assets use brand-kit-assets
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
  signedUrl: string; // Public URL for embeddable link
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
  return {
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
  };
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
      y:
        (Number(parent.y) || 0) +
        ((Number(parent.height) || 0) - scaled.height) / 2,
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
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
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
    groupIds: groupIdForRun(opts.provenance?.runId),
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
      ...(opts.provenance
        ? {
            loomic: {
              ...opts.provenance,
              createdAt: opts.provenance.createdAt ?? new Date().toISOString(),
            },
          }
        : {}),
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
      ...(opts.durationSeconds != null
        ? { durationSeconds: opts.durationSeconds }
        : {}),
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.prompt ? { prompt: opts.prompt } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Public API — Read-Modify-Write canvas content
// ---------------------------------------------------------------------------

import sharp from "sharp";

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
export function bucketFromSignedUrl(
  url: string | undefined,
): string | undefined {
  if (!url) return undefined;
  const match = url.match(
    /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\//,
  );
  return match?.[1];
}

/**
 * 同一次 run 产出的图自动成组。
 *
 * 对标 TapNow 的「一组结果」：一次任务出的 N 张在画布上是一个整体，可以整组移动、整组导出。
 * 触发条件用 runId 而不是"同一批数量"，是因为重生成必然是新 run ——
 * 于是「重生成不覆盖原来的结果」这件事天然成立，不需要额外判断。
 */
export function groupIdForRun(runId: string | undefined): string[] {
  if (typeof runId !== "string" || runId.length === 0) return [];
  // Excalidraw 的 groupIds 只是字符串标识，不做格式校验；加前缀便于在画布数据里辨认来源
  return [`run-${runId}`];
}

export async function insertImageElement(
  client: {
    from: (table: string) => any;
    storage: { from: (bucket: string) => any };
  },
  opts: ImageInsertOpts,
  // Partial: models often send size without coordinates (or vice versa) —
  // any missing part is auto-located by calculateAutoPlacement below.
  explicitPlacement?: Partial<Placement>,
): Promise<InsertResult> {
  // 1. Download image from storage and convert to base64 dataURL
  const { data: blob, error: dlError } = await client.storage
    .from(opts.bucket ?? CANVAS_FILES_BUCKET)
    .download(opts.objectPath);

  if (dlError || !blob) {
    throw new Error(
      `Failed to download image from storage: ${dlError?.message ?? "no data"}`,
    );
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  const base64 = buffer.toString("base64");
  const dataURL = `data:${opts.mimeType};base64,${base64}`;
  const bucket = opts.bucket ?? CANVAS_FILES_BUCKET;

  /**
   * 存 base64 还是存链接，取决于图片大小——但**渲染优先**。
   *
   * 之前一律存链接，结果 workspace-assets 是私有桶：getPublicUrl 给的地址取不到图，
   * Excalidraw 拿到一个不可用的 src，画布上就是一排灰框。所以：
   *   - 图不大（编码后 ≤ 400KB）→ 内嵌 dataURL，自给自足，任何客户端都能渲染；
   *   - 图很大 → 才退回链接，避免整行 JSON 变得又大又慢（同步锁等待会撞 statement timeout）。
   * 400KB 的 base64 约等于 300KB 原图，生成图通常 50–200KB，绝大多数走内嵌这条。
   */
  // 私有桶（workspace-assets）里的图没法靠 URL 渲染：public URL 403、签名 URL 会过期，
  // 画布上就是一排灰框。这类图只能内嵌；但原图可能 1–2MB，几张就把整行撑到几 MB，
  // 读改写越来越慢，所以超过阈值先缩一版再内嵌——画布上的显示尺寸本来也用不上原图。
  const EMBED_LIMIT = 400_000;
  // 所有存用户作品的桶现在都是私有的：project-assets / canvases / deliverables
  // 也一起私有化之后，这里如果还去要 publicUrl，画布上就是灰框。
  // 落在这个集合里的桶一律内嵌（超限先缩图再内嵌）。
  const PRIVATE_BUCKETS = new Set([
    "workspace-assets",
    "project-assets",
    "canvases",
    "deliverables",
  ]);
  const isPrivateBucket = PRIVATE_BUCKETS.has(bucket);
  const publicUrl = (
    client.storage.from(bucket) as {
      getPublicUrl?: (path: string) => { data?: { publicUrl?: string } };
    }
  ).getPublicUrl?.(opts.objectPath)?.data?.publicUrl;

  let embedDataURL = false;
  let fileRef = publicUrl ?? dataURL;
  if (isPrivateBucket || !publicUrl) {
    if (base64.length <= EMBED_LIMIT) {
      fileRef = dataURL;
      embedDataURL = true;
    } else {
      try {
        const shrunk = await sharp(buffer)
          .resize({
            width: 1400,
            height: 1400,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 82 })
          .toBuffer();
        fileRef = `data:image/jpeg;base64,${shrunk.toString("base64")}`;
        embedDataURL = true;
      } catch (err) {
        // 缩不动就退回原图内嵌：宁可行大一点，也不要灰框。
        console.warn("[canvas-element-writer] 压缩失败，内嵌原图:", err);
        fileRef = dataURL;
        embedDataURL = true;
      }
    }
  }

  // 2. 读 → 改 → 写，带乐观锁（canvases.revision）。
  //
  // 这段以前是"读一次、改一次、整行写回"：agent 插图与用户自动保存撞在一起时，
  // 后写者把前写者的整份内容覆盖掉，丢的是一整批元素（库里最大一行 8.3MB）。
  // 现在每次写入带 where revision = 读到的值，0 行更新即"别人先改了"，重读重试。
  const fileId = generateId();
  const MAX_ATTEMPTS = 4;
  let lastError: { message: string } | null = null;
  let lastElementId: string | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { data, error } = await client
      .from("canvases")
      .select("content, revision")
      .eq("id", opts.canvasId)
      .single();

    if (error || !data) {
      throw new Error(`Canvas not found: ${opts.canvasId}`);
    }

    const content = (data.content as CanvasContent) ?? {
      elements: [],
      appState: {},
    };
    const elements: CanvasElement[] =
      (content.elements as CanvasElement[]) ?? [];
    const files =
      ((content as any).files as Record<string, Record<string, unknown>>) ?? {};

    // 同一张图可能被插两次：agent 侧插入和 worker 兜底各来一遍，两边读到的都是旧快照。
    // 查重优先看显式记录的 objectPath —— 私有桶的图内嵌成 dataURL 后，base64 里
    // 没有任何路径或文件名，靠 includes 永远匹配不到（之前"已修复"的重复插入其实还在）。
    const baseName = opts.objectPath.split("/").pop() ?? opts.objectPath;
    const existingFile = Object.entries(files).find(([, file]) => {
      const entry = file as {
        objectPath?: string;
        storageUrl?: string;
        dataURL?: string;
      };
      if (entry?.objectPath) return entry.objectPath === opts.objectPath;
      const ref = String(entry?.storageUrl ?? entry?.dataURL ?? "");
      return (
        ref.includes(opts.objectPath) ||
        (baseName.length > 8 && ref.includes(baseName))
      );
    });
    if (existingFile) {
      const [existingFileId] = existingFile;
      const existingElement = elements.find(
        (element) =>
          !element.isDeleted &&
          String((element as { fileId?: string }).fileId) === existingFileId,
      );
      if (existingElement) {
        console.log(
          `[canvas-element-writer] 已存在，跳过插入 canvasId=${opts.canvasId} elementId=${existingElement.id}`,
        );
        return { elementId: String(existingElement.id) };
      }
    }

    // 3. Placement — honor explicit width/height when given, auto-locate the rest.
    const auto = calculateAutoPlacement(
      elements,
      explicitPlacement?.width ?? opts.width,
      explicitPlacement?.height ?? opts.height,
      IMAGE_MAX_SIZE,
      opts.provenance?.parentElementIds,
    );
    const hasCanvasParent = Boolean(
      opts.provenance?.parentElementIds?.some((id) =>
        elements.some(
          (element) => !element.isDeleted && String(element.id) === id,
        ),
      ),
    );
    const placement: Placement = {
      x: hasCanvasParent ? auto.x : (explicitPlacement?.x ?? auto.x),
      y: hasCanvasParent ? auto.y : (explicitPlacement?.y ?? auto.y),
      width: explicitPlacement?.width ?? auto.width,
      height: explicitPlacement?.height ?? auto.height,
    };

    // 4. 元素只在第一轮生成，重试时复用，避免同一个文件出现两个 id
    const element = buildImageElement(fileId, placement, opts);
    lastElementId = String(element.id);

    const updatedFiles = {
      ...files,
      [fileId]: {
        id: fileId,
        // 小图内嵌（渲染永远可用），大图用链接（避免整行过大）。见上面的说明。
        ...(embedDataURL ? { dataURL: fileRef } : { storageUrl: fileRef }),
        // 显式记录来源对象路径，供查重使用
        objectPath: opts.objectPath,
        mimeType: opts.mimeType,
        created: Date.now(),
      },
    };

    const updatedContent = {
      ...content,
      elements: [...elements, element],
      files: updatedFiles,
    };

    // 5. CAS 写入
    const { data: written, error: writeError } = await client
      .from("canvases")
      .update({ content: updatedContent as unknown as Json })
      .eq("id", opts.canvasId)
      .eq("revision", data.revision ?? 0)
      .select("id");

    if (!writeError && written && written.length > 0) {
      lastError = null;
      break;
    }

    const conflict: { message: string } = writeError ?? {
      message: "revision conflict (another writer updated the canvas)",
    };
    lastError = conflict;
    const retriable =
      /timeout|canceling statement|lock|revision conflict/i.test(
        conflict.message,
      );
    if (!retriable) break;
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }

  if (lastError) {
    throw new Error(`Failed to write canvas: ${lastError.message}`);
  }

  console.log(
    `[canvas-element-writer] image inserted canvasId=${opts.canvasId} elementId=${lastElementId}`,
  );
  return { elementId: lastElementId as string };
}

/**
 * Insert a video element into a canvas. Videos use Excalidraw's `embeddable`
 * type with a link URL — no files map entry needed.
 */
export async function insertVideoElement(
  client: {
    from: (table: string) => any;
    storage: { from: (bucket: string) => any };
  },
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

  const content = (data.content as CanvasContent) ?? {
    elements: [],
    appState: {},
  };
  const elements: CanvasElement[] = (content.elements as CanvasElement[]) ?? [];

  // 2. Placement
  const placement =
    explicitPlacement ??
    calculateAutoPlacement(elements, opts.width, opts.height, VIDEO_MAX_SIZE);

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

  console.log(
    `[canvas-element-writer] video inserted canvasId=${opts.canvasId} elementId=${element.id}`,
  );
  return { elementId: element.id as string };
}
