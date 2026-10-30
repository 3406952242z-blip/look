import type { CanvasContent, CanvasDetail, Json } from "@loomic/shared";

import type { AuthenticatedUser, UserSupabaseClient } from "../../supabase/user.js";

export class CanvasServiceError extends Error {
  readonly statusCode: number;
  readonly code: "canvas_not_found" | "canvas_save_failed" | "canvas_query_failed";

  constructor(
    code: "canvas_not_found" | "canvas_save_failed" | "canvas_query_failed",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type CanvasService = {
  getCanvas(user: AuthenticatedUser, canvasId: string): Promise<CanvasDetail>;
  /** 只读版本号：客户端据此判断画布是否被 agent/worker 改过 */
  getCanvasVersion(
    user: AuthenticatedUser,
    canvasId: string,
  ): Promise<{ updatedAt: string | null }>;
  saveCanvasContent(
    user: AuthenticatedUser,
    canvasId: string,
    content: CanvasContent,
  ): Promise<void>;
};

/**
 * Marker prefix for files that have been extracted to Supabase Storage.
 * Format: `oss://bucket/objectPath`
 */
const OSS_MARKER_PREFIX = "oss://";
const CANVAS_FILES_BUCKET = "project-assets";

export function createCanvasService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
}): CanvasService {
  return {
    async getCanvas(user, canvasId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("canvases")
        .select("id, name, project_id, content")
        .eq("id", canvasId)
        .single();

      if (error || !data) {
        throw new CanvasServiceError("canvas_not_found", "Canvas not found.", 404);
      }

      const content = (data.content as CanvasContent) ?? { elements: [], appState: {} };

      // Resolve OSS-stored files back to base64 dataURLs for the frontend
      const resolvedContent = await resolveFilesFromStorage(client, content);

      return {
        id: data.id,
        name: data.name,
        projectId: data.project_id,
        content: resolvedContent,
      };
    },

    async saveCanvasContent(user, canvasId, content) {
      const client = options.createUserClient(user.accessToken);

      // Storage policies key on the first path segment being the workspace id, so
      // the object path has to be workspace-scoped. The old path was
      // `canvas-files/<canvasId>/...`, every upload was rejected, and the
      // graceful-degradation branch silently kept 5MB of base64 inline in the
      // row — which is why opening a canvas transferred megabytes.
      const workspaceId = await resolveCanvasWorkspaceId(client, canvasId);

      // Extract base64 files to Storage, replacing dataURLs with oss:// markers
      const leanContent = await extractFilesToStorage(client, canvasId, workspaceId, content);

      // 0 行更新不算 error：画布被删、id 打错、或用别人的画布（RLS 过滤掉）时
      // 以前一律回 200 {ok:true}，前端据此清掉 dirty 标记 → 编辑静默丢失。
      //
      // 同时用 revision 做乐观锁：冲突说明 agent 刚往这张画布写过东西，
      // 直接覆盖会把它的元素冲掉；重读一次 revision 再写，让双方都落到画布上。
      const { data: current, error: readError } = await client
        .from("canvases")
        .select("revision")
        .eq("id", canvasId)
        .maybeSingle();
      if (readError) {
        throw new CanvasServiceError("canvas_query_failed", "Unable to read canvas version.", 500);
      }
      if (!current) {
        throw new CanvasServiceError("canvas_not_found", "Canvas not found.", 404);
      }

      let savedRows: { id: string }[] | null = null;
      let error: { message: string } | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await client
          .from("canvases")
          .update({ content: leanContent as unknown as Json })
          .eq("id", canvasId)
          .eq("revision", (current.revision as number) + attempt)
          .select("id");
        savedRows = result.data as { id: string }[] | null;
        error = result.error as { message: string } | null;
        if (!error && savedRows && savedRows.length > 0) break;
        if (error) break;
        // 0 行 = 版本已被别人推进，交给下一轮（revision + 1）再试
        console.warn(
          `[canvas] save conflict on revision ${(current.revision as number) + attempt}, retrying`,
        );
      }

      if (error) {
        throw new CanvasServiceError("canvas_save_failed", "Unable to save canvas.", 500);
      }
      if (!savedRows || savedRows.length === 0) {
        throw new CanvasServiceError("canvas_save_failed", "Unable to save canvas (conflict).", 409);
      }
    },
    /** 只读版本号，供客户端低成本判断画布是否被改过（不读内容、不下载图片） */
    async getCanvasVersion(user: AuthenticatedUser, canvasId: string) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("canvases")
        .select("updated_at")
        .eq("id", canvasId)
        .maybeSingle();
      if (error) {
        throw new CanvasServiceError("canvas_query_failed", "Unable to read canvas version.", 500);
      }
      if (!data) {
        throw new CanvasServiceError("canvas_not_found", "Canvas not found.", 404);
      }
      return { updatedAt: (data as { updated_at?: string | null }).updated_at ?? null };
    },
  };

}

// ---------------------------------------------------------------------------
// File extraction (save path): base64 dataURL → Supabase Storage + oss:// marker
// ---------------------------------------------------------------------------

type CanvasFileRecord = Record<string, Record<string, unknown>>;

async function extractFilesToStorage(
  client: UserSupabaseClient,
  canvasId: string,
  workspaceId: string | null,
  content: CanvasContent,
): Promise<CanvasContent> {
  const files = (content as { files?: CanvasFileRecord }).files;
  if (!files || Object.keys(files).length === 0) {
    return content;
  }

  const updatedFiles: CanvasFileRecord = {};

  await Promise.all(
    Object.entries(files).map(async ([fileId, fileData]) => {
      const dataURL = fileData.dataURL as string | undefined;

      // Already extracted to storage — keep marker
      if (dataURL?.startsWith(OSS_MARKER_PREFIX)) {
        updatedFiles[fileId] = fileData;
        return;
      }

      // Only process base64 data URLs
      if (!dataURL?.startsWith("data:")) {
        updatedFiles[fileId] = fileData;
        return;
      }

      try {
        const { buffer, mimeType } = parseDataURL(dataURL);
        const ext = mimeToExt(mimeType);
        const objectPath = workspaceId
          ? `canvas-files/${workspaceId}/${canvasId}/${fileId}.${ext}`
          : `canvas-files/${canvasId}/${fileId}.${ext}`;

        // Upsert: the same file ID may be re-saved
        const { error: uploadError } = await client.storage
          .from(CANVAS_FILES_BUCKET)
          .upload(objectPath, buffer, { contentType: mimeType, upsert: true });

        if (uploadError) {
          // On upload failure, keep the original base64 (graceful degradation)
          updatedFiles[fileId] = fileData;
          return;
        }

        updatedFiles[fileId] = {
          ...fileData,
          dataURL: `${OSS_MARKER_PREFIX}${CANVAS_FILES_BUCKET}/${objectPath}`,
        };
      } catch {
        // Unparseable dataURL — keep as-is
        updatedFiles[fileId] = fileData;
      }
    }),
  );

  return {
    ...content,
    files: updatedFiles,
  } as CanvasContent;
}

// ---------------------------------------------------------------------------
// File resolution (load path): oss:// marker → base64 dataURL
// ---------------------------------------------------------------------------

async function resolveFilesFromStorage(
  client: UserSupabaseClient,
  content: CanvasContent,
): Promise<CanvasContent> {
  const files = (content as { files?: CanvasFileRecord }).files;
  if (!files || Object.keys(files).length === 0) {
    return content;
  }

  // Separate OSS files from inline files
  const updatedFiles: CanvasFileRecord = {};
  const ossEntries: Array<{ fileId: string; fileData: Record<string, unknown>; bucket: string; objectPath: string }> = [];

  for (const [fileId, fileData] of Object.entries(files)) {
    const dataURL = fileData.dataURL as string | undefined;
    if (!dataURL?.startsWith(OSS_MARKER_PREFIX)) {
      updatedFiles[fileId] = fileData;
      continue;
    }

    const ref = dataURL.slice(OSS_MARKER_PREFIX.length);
    const slashIdx = ref.indexOf("/");
    if (slashIdx === -1) continue;
    ossEntries.push({
      fileId,
      fileData,
      bucket: ref.slice(0, slashIdx),
      objectPath: ref.slice(slashIdx + 1),
    });
  }

  if (ossEntries.length === 0) {
    return content;
  }

  // Resolve public URLs instead of downloading each file
  // Group by bucket (normally all in one bucket)
  const byBucket = new Map<string, typeof ossEntries>();
  for (const entry of ossEntries) {
    const list = byBucket.get(entry.bucket) ?? [];
    list.push(entry);
    byBucket.set(entry.bucket, list);
  }

  for (const [bucket, entries] of byBucket) {
    for (const entry of entries) {
      const { data } = client.storage
        .from(bucket)
        .getPublicUrl(entry.objectPath);
      updatedFiles[entry.fileId] = {
        ...entry.fileData,
        dataURL: undefined,
        storageUrl: data.publicUrl,
      };
    }
  }

  return {
    ...content,
    files: updatedFiles,
  } as CanvasContent;
}

async function resolveCanvasWorkspaceId(
  client: UserSupabaseClient,
  canvasId: string,
): Promise<string | null> {
  const { data } = await client
    .from("canvases")
    .select("project_id, projects(workspace_id)")
    .eq("id", canvasId)
    .maybeSingle();

  const embedded = (data as { projects?: { workspace_id?: string } | null } | null)?.projects;
  return embedded?.workspace_id ?? null;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function parseDataURL(dataURL: string): { buffer: Buffer; mimeType: string } {
  // Format: data:[<mediatype>][;base64],<data>
  const match = dataURL.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    throw new Error("Invalid data URL");
  }
  return {
    mimeType: match[1]!,
    buffer: Buffer.from(match[2]!, "base64"),
  };
}

function mimeToExt(mimeType: string): string {
  switch (mimeType) {
    case "image/png": return "png";
    case "image/jpeg": return "jpg";
    case "image/webp": return "webp";
    case "image/svg+xml": return "svg";
    case "image/gif": return "gif";
    default: return "bin";
  }
}
