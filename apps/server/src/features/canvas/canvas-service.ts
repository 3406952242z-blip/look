import type { CanvasContent, CanvasDetail, Json } from "@loomic/shared";

import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

export class CanvasServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "canvas_not_found"
    | "canvas_save_failed"
    | "canvas_query_failed";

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
  /**
   * baseRevision 是浏览器这份快照基于哪一版。落后时服务端按元素 id 并集合并，
   * 而不是用旧快照覆盖 —— 覆盖会静默删掉 agent 刚插进画布的元素。
   */
  saveCanvasContent(
    user: AuthenticatedUser,
    canvasId: string,
    content: CanvasContent,
    baseRevision?: number,
  ): Promise<{ merged: boolean; revision: number }>;
};

/**
 * Marker prefix for files that have been extracted to Supabase Storage.
 * Format: `oss://bucket/objectPath`
 */
/** 画布内联文件 URL 的有效期：一年。URL 会被持久化进画布内容，
 *  短 TTL 等于给老画布埋定时炸弹。 */
const CANVAS_STORAGE_URL_TTL_SECONDS = 60 * 60 * 24 * 365;

const OSS_MARKER_PREFIX = "oss://";
const CANVAS_FILES_BUCKET = "project-assets";

export function createCanvasService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
  /**
   * Storage 写入必须用 service role。
   *
   * 实测：用户端上传到 project-assets 一律 400「new row violates row-level security policy」，
   * 而 canvanes.workspace_id 还是空的（策略按第一段路径 = workspace id 匹配，永远匹配不上），
   * 于是这段外置逻辑每次都走 catch 优雅降级，把 2.2MB base64 原样留在行里 ——
   * 打开画布、打开分享链接全是十几秒。上传是服务端自己的桶，用 service role 是正解。
   */
  adminClient?: { storage: UserSupabaseClient["storage"] };
}): CanvasService {
  return {
    async getCanvas(user, canvasId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("canvases")
        .select("id, name, project_id, content, revision")
        .eq("id", canvasId)
        .single();

      if (error || !data) {
        throw new CanvasServiceError(
          "canvas_not_found",
          "Canvas not found.",
          404,
        );
      }

      const content = (data.content as CanvasContent) ?? {
        elements: [],
        appState: {},
      };

      // Resolve OSS-stored files back to base64 dataURLs for the frontend
      const resolvedContent = await resolveFilesFromStorage(client, content);

      return {
        id: data.id,
        name: data.name,
        projectId: data.project_id,
        // revision 必须跟着内容一起出去：前端保存时要带回来，
        // 服务端才知道这份快照是否落后于 agent 的写入。
        revision: (data.revision as number | undefined) ?? 0,
        content: resolvedContent,
      };
    },

    async saveCanvasContent(user, canvasId, content, baseRevision) {
      const client = options.createUserClient(user.accessToken);

      // Storage policies key on the first path segment being the workspace id, so
      // the object path has to be workspace-scoped. The old path was
      // `canvas-files/<canvasId>/...`, every upload was rejected, and the
      // graceful-degradation branch silently kept 5MB of base64 inline in the
      // row — which is why opening a canvas transferred megabytes.
      const workspaceId = await resolveCanvasWorkspaceId(client, canvasId);

      // Extract base64 files to Storage, replacing dataURLs with oss:// markers
      const leanContent = await extractFilesToStorage(
        (options.adminClient ?? client) as UserSupabaseClient,
        canvasId,
        workspaceId,
        content,
      );

      // 0 行更新不算 error：画布被删、id 打错、或用别人的画布（RLS 过滤掉）时
      // 以前一律回 200 {ok:true}，前端据此清掉 dirty 标记 → 编辑静默丢失。
      const readCurrent = async () => {
        const { data, error } = await client
          .from("canvases")
          .select("revision, content")
          .eq("id", canvasId)
          .maybeSingle();
        if (error) {
          throw new CanvasServiceError(
            "canvas_query_failed",
            "Unable to read canvas version.",
            500,
          );
        }
        if (!data) {
          throw new CanvasServiceError(
            "canvas_not_found",
            "Canvas not found.",
            404,
          );
        }
        return {
          revision: data.revision as number,
          content: data.content as unknown as CanvasContent,
        };
      };

      /**
       * 合并策略。
       *
       * 以前这里是个"重试到写成功为止"的循环：版本对不上就拿 revision + 1 再写一次，
       * 于是**必然成功** —— 浏览器里那份旧快照把 agent 刚插进去的元素整片覆盖掉。
       * 用户看到的就是"厨房和浴室这两张生成成功了，但画布上只剩 3 个元素，
       * 那两张 id 已经查不到"，紧接着 agent 拿着查不到的 id 去生图，整个 run 失败。
       *
       * 现在按"谁有权删什么"来判定，而不是按版本号：
       *   - 浏览器是它自己画的东西的权威，所以普通元素以它为准（删了就是删了）；
       *   - customData.source === "generated" 的元素是 agent/worker 落进来的，
       *     浏览器那份快照里没有，只可能是"它还没看到"，不是"用户删了它" —— 补回去。
       * 这样不需要前端配合，也不会把用户手画的东西复活。
       */
      const mergeGeneratedElements = (
        server: CanvasContent,
        fromClient: CanvasContent,
      ): { content: CanvasContent; restored: number } => {
        const clientIds = new Set(
          ((fromClient.elements ?? []) as { id?: string }[])
            .map((el) => el.id)
            .filter((id): id is string => typeof id === "string"),
        );
        const orphaned = (
          (server.elements ?? []) as Record<string, unknown>[]
        ).filter((el) => {
          const id = el?.id;
          if (typeof id !== "string" || clientIds.has(id)) return false;
          const custom = (el as { customData?: { source?: string } })
            .customData;
          return custom?.source === "generated";
        });
        if (orphaned.length === 0) return { content: fromClient, restored: 0 };

        // 元素补回来了，**它们引用的文件也必须一起补**。
        // Excalidraw 是按 element.fileId 去 content.files 里取图渲染的；
        // 只把 element 塞回去、files 仍用浏览器那份快照，结果就是
        // "元素在、图是裂的" —— 之前 5 个元素只剩 1 条 files 就是这么来的，
        // 用户看到的现象是「生成成功了，刷新一下图全没了」。
        const serverFiles = ((server as { files?: Record<string, unknown> })
          .files ?? {}) as Record<string, unknown>;
        const mergedFiles: Record<string, unknown> = {
          ...(((fromClient as { files?: Record<string, unknown> }).files ??
            {}) as Record<string, unknown>),
        };
        let restoredFiles = 0;
        for (const el of orphaned as { fileId?: unknown }[]) {
          const fid = el?.fileId;
          if (typeof fid !== "string" || mergedFiles[fid]) continue;
          const file = serverFiles[fid];
          if (file) {
            mergedFiles[fid] = file;
            restoredFiles += 1;
          }
        }
        if (restoredFiles > 0) {
          console.warn(
            `[canvas] 同时补回 ${restoredFiles} 个文件条目（元素没有文件就会裂图）`,
          );
        }

        return {
          content: {
            ...fromClient,
            elements: [
              ...((fromClient.elements ?? []) as unknown[]),
              ...orphaned,
            ] as CanvasContent["elements"],
            files: mergedFiles,
          } as CanvasContent,
          restored: orphaned.length,
        };
      };

      let current = await readCurrent();
      const firstMerge = mergeGeneratedElements(current.content, leanContent);
      let toWrite = firstMerge.content;
      let merged = firstMerge.restored > 0;
      if (merged) {
        console.warn(
          `[canvas] save would have dropped ${firstMerge.restored} generated element(s) — restored them` +
            (typeof baseRevision === "number"
              ? ` (client base ${baseRevision}, current ${current.revision})`
              : ""),
        );
      }

      const write = async (payload: CanvasContent, revision: number) => {
        const result = await client
          .from("canvases")
          .update({ content: payload as unknown as Json })
          .eq("id", canvasId)
          .eq("revision", revision)
          .select("id");
        return {
          rows: result.data as { id: string }[] | null,
          error: result.error as { message: string } | null,
        };
      };

      let { rows, error } = await write(toWrite, current.revision);

      // 0 行且无错误 = 恰好在读和写之间被别人推进了。重读、合并、再写一次；
      // 再失败就如实回 409，让浏览器重新拉一次画布，而不是装作成功。
      if (!error && (!rows || rows.length === 0)) {
        current = await readCurrent();
        const retryMerge = mergeGeneratedElements(current.content, toWrite);
        toWrite = retryMerge.content;
        merged = merged || retryMerge.restored > 0;
        ({ rows, error } = await write(toWrite, current.revision));
      }

      if (error) {
        throw new CanvasServiceError(
          "canvas_save_failed",
          "Unable to save canvas.",
          500,
        );
      }
      if (!rows || rows.length === 0) {
        throw new CanvasServiceError(
          "canvas_save_failed",
          "Unable to save canvas (conflict).",
          409,
        );
      }

      return { merged, revision: current.revision + 1 };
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
        throw new CanvasServiceError(
          "canvas_query_failed",
          "Unable to read canvas version.",
          500,
        );
      }
      if (!data) {
        throw new CanvasServiceError(
          "canvas_not_found",
          "Canvas not found.",
          404,
        );
      }
      return {
        updatedAt: (data as { updated_at?: string | null }).updated_at ?? null,
      };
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
  const ossEntries: Array<{
    fileId: string;
    fileData: Record<string, unknown>;
    bucket: string;
    objectPath: string;
  }> = [];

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

  // 这里的 storageUrl 会被写进画布元素持久化下来，所以签名有效期必须长：
    // 短 TTL 会让用户下次打开老画布时看到一堆裂图，而且没有任何提示。
    //
    // Supabase 新版 API key（`sb_secret_…` / `sb_publishable_…`，非 JWT）不支持
    // signing API：createSignedUrl 会返回 "Invalid Compact JWS" 且 data 为 null。
    // 公共桶也会因此退化成 storageUrl=undefined → 前端整页裂图且无任何提示。
    // 所以签名拿不到时必须回退到 public URL，不能让文件静默丢失。
    for (const [bucket, entries] of byBucket) {
      for (const entry of entries) {
        const { data } = await client.storage
          .from(bucket)
          .createSignedUrl(entry.objectPath, CANVAS_STORAGE_URL_TTL_SECONDS);
        const storageUrl =
          data?.signedUrl ??
          client.storage.from(bucket).getPublicUrl(entry.objectPath).data.publicUrl;
        updatedFiles[entry.fileId] = {
          ...entry.fileData,
          dataURL: undefined,
          storageUrl,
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

  const embedded = (
    data as { projects?: { workspace_id?: string } | null } | null
  )?.projects;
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
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    case "image/gif":
      return "gif";
    default:
      return "bin";
  }
}
