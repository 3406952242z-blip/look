import type {
  ProjectCreateRequest,
  ProjectSummary,
  ProjectUpdateRequest,
} from "@loomic/shared";

import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";
import {
  BootstrapError,
  type ViewerService,
} from "../bootstrap/ensure-user-foundation.js";
import { resolvePersonalWorkspaceCached } from "../bootstrap/workspace-resolver.js";

// 缩略图属于用户作品，必须放私有桶（签名访问）。
// project-assets 现在只放平台示例素材，是公开桶——混在一起的话，
// 要么用户作品被匿名下载，要么示例图全 403，两头不对。
const THUMBNAIL_BUCKET = "workspace-assets";
/** 缩略图签名有效期：7 天。列表每次都会重签，够长就不会出现「开着页面图突然裂」。 */
const THUMBNAIL_URL_TTL_SECONDS = 60 * 60 * 24 * 7;
const PROJECT_QUERY_FAILED_MESSAGE = "Unable to load projects.";
const PROJECT_CREATE_FAILED_MESSAGE = "Unable to create project.";
const PROJECT_DELETE_FAILED_MESSAGE = "Unable to delete project.";
const PROJECT_NOT_FOUND_MESSAGE = "Project not found.";
const PROJECT_UPDATE_FAILED_MESSAGE = "Unable to update project.";
const PROJECT_SLUG_TAKEN_MESSAGE =
  "Project slug is already taken in this workspace.";

export type ProjectService = {
  archiveProject(user: AuthenticatedUser, projectId: string): Promise<void>;
  createProject(
    user: AuthenticatedUser,
    input: ProjectCreateRequest,
  ): Promise<ProjectSummary>;
  getProject(
    user: AuthenticatedUser,
    projectId: string,
  ): Promise<{
    id: string;
    name: string;
    slug: string;
    description: string | null;
    workspace_id: string;
    brand_kit_id: string | null;
    created_at: string;
    updated_at: string;
  }>;
  listProjects(user: AuthenticatedUser): Promise<ProjectSummary[]>;
  saveThumbnail(
    user: AuthenticatedUser,
    projectId: string,
    buffer: Buffer,
    mimeType: string,
  ): Promise<{ thumbnailUrl: string }>;
  updateProject(
    user: AuthenticatedUser,
    projectId: string,
    input: ProjectUpdateRequest,
  ): Promise<void>;
};

export class ProjectServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "project_create_failed"
    | "project_delete_failed"
    | "project_not_found"
    | "project_query_failed"
    | "project_slug_taken"
    | "project_update_failed";

  constructor(
    code:
      | "project_create_failed"
      | "project_delete_failed"
      | "project_not_found"
      | "project_query_failed"
      | "project_slug_taken"
      | "project_update_failed",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function createProjectService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
  viewerService: ViewerService;
}): ProjectService {
  return {
    async archiveProject(user, projectId) {
      const client = options.createUserClient(user.accessToken);

      const { data: existing, error: findError } = await client
        .from("projects")
        .select("id")
        .eq("id", projectId)
        .is("archived_at", null)
        .maybeSingle();

      if (findError) {
        throw new ProjectServiceError(
          "project_delete_failed",
          PROJECT_DELETE_FAILED_MESSAGE,
          500,
        );
      }

      if (!existing) {
        throw new ProjectServiceError(
          "project_not_found",
          PROJECT_NOT_FOUND_MESSAGE,
          404,
        );
      }

      const { error: updateError } = await client
        .from("projects")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", projectId);

      if (updateError) {
        throw new ProjectServiceError(
          "project_delete_failed",
          PROJECT_DELETE_FAILED_MESSAGE,
          500,
        );
      }
    },
    async getProject(user, projectId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("projects")
        .select(
          "id, name, slug, description, workspace_id, brand_kit_id, style_prompt, created_at, updated_at",
        )
        .eq("id", projectId)
        .is("archived_at", null)
        .maybeSingle();

      if (error)
        throw new ProjectServiceError(
          "project_query_failed",
          "Failed to load project.",
          500,
        );
      if (!data)
        throw new ProjectServiceError(
          "project_not_found",
          "Project not found.",
          404,
        );
      return data;
    },
    async createProject(user, input) {
      await ensureFoundation(
        options.viewerService,
        user,
        "project_create_failed",
      );

      const client = options.createUserClient(user.accessToken);
      const workspace =
        (await resolvePersonalWorkspaceCached(client, user.id)) ??
        (await resolvePersonalWorkspace(
          client,
          user.id,
          "project_create_failed",
        ));
      const normalizedName = input.name.trim();
      const slug = slugify(normalizedName);

      const { data, error } = await client.rpc("create_project_with_canvas", {
        p_workspace_id: workspace.id,
        p_name: normalizedName,
        p_slug: slug,
        p_description: (normalizeDescription(input.description) ??
          "") as string,
        p_canvas_name: "Main Canvas",
      });

      if (error) {
        throw mapProjectCreateError(error);
      }

      const result = data as {
        project: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          created_at: string;
          updated_at: string;
          workspace_id: string;
        };
        canvas: {
          id: string;
          name: string;
          is_primary: boolean;
        };
      } | null;

      if (!result?.project?.id || !result?.canvas?.id) {
        throw new ProjectServiceError(
          "project_create_failed",
          PROJECT_CREATE_FAILED_MESSAGE,
          500,
        );
      }

      return mapProjectSummary({
        canvas: result.canvas,
        project: result.project,
        workspace,
      });
    },
    async listProjects(user) {
      // Skip bootstrap for read-only queries — user is already authenticated,
      // and /api/viewer handles bootstrap on page load.
      const client = options.createUserClient(user.accessToken);
      // Cached: a page load hits several list endpoints that all need this id.
      const workspace =
        (await resolvePersonalWorkspaceCached(client, user.id)) ??
        (await resolvePersonalWorkspace(
          client,
          user.id,
          "project_query_failed",
        ));
      // One round trip instead of two: the primary canvas is embedded rather
      // than fetched with a second `.in(project_id, [...])` query. Two queries at
      // ~700ms each was the bulk of this endpoint's cost.
      const { data: projects, error: projectQueryError } = await client
        .from("projects")
        .select(
          "id, name, slug, description, created_at, updated_at, workspace_id, thumbnail_path, canvases!inner(id, name, is_primary)",
        )
        .eq("workspace_id", workspace.id)
        .is("archived_at", null)
        .eq("canvases.is_primary", true)
        .order("updated_at", { ascending: false });

      if (projectQueryError) {
        throw new ProjectServiceError(
          "project_query_failed",
          PROJECT_QUERY_FAILED_MESSAGE,
          500,
        );
      }

      if (!projects.length) {
        return [];
      }

      const primaryCanvasByProjectId = new Map(
        projects.map((project) => [
          project.id,
          Array.isArray(project.canvases) ? project.canvases[0] : undefined,
        ]),
      );

      // Generate public thumbnail URLs for projects that have them
      const thumbnailUrls = await generateThumbnailUrls(
        client,
        projects.filter((p) => p.thumbnail_path),
      );

      // 剩下那些还没缩略图的（老项目 / 从没导出过的）拿画布首图顶一下，
      // 否则列表里全是灰块，用户根本分不清哪个项目是哪个。
      const missingCoverCanvasIds = projects
        .filter((p) => !p.thumbnail_path)
        .map((p) => primaryCanvasByProjectId.get(p.id)?.id)
        .filter((id): id is string => Boolean(id));
      const coverUrls = await resolveCoverFallbackUrls(
        client,
        missingCoverCanvasIds,
      );

      return projects.map((project) => {
        const canvas = primaryCanvasByProjectId.get(project.id);

        if (!canvas) {
          throw new ProjectServiceError(
            "project_query_failed",
            PROJECT_QUERY_FAILED_MESSAGE,
            500,
          );
        }

        return mapProjectSummary({
          canvas,
          project,
          thumbnailUrl:
            thumbnailUrls.get(project.id) ??
            (canvas.id ? coverUrls.get(canvas.id) : undefined) ??
            null,
          workspace,
        });
      });
    },

    async saveThumbnail(user, projectId, buffer, mimeType) {
      const client = options.createUserClient(user.accessToken);

      // Resolve workspace_id — RLS requires first path segment to be the workspace UUID
      const { data: proj } = await client
        .from("projects")
        .select("workspace_id")
        .eq("id", projectId)
        .single();
      if (!proj) {
        throw new ProjectServiceError(
          "project_create_failed",
          "Project not found.",
          404,
        );
      }

      const ext = mimeType === "image/webp" ? "webp" : "png";
      const objectPath = `${proj.workspace_id}/${projectId}/thumbnail.${ext}`;

      const { error: uploadError } = await client.storage
        .from(THUMBNAIL_BUCKET)
        .upload(objectPath, buffer, { contentType: mimeType, upsert: true });

      if (uploadError) {
        throw new ProjectServiceError(
          "project_create_failed",
          `Thumbnail upload failed: ${uploadError.message}`,
          500,
        );
      }

      const { error: updateError } = await client
        .from("projects")
        .update({ thumbnail_path: objectPath })
        .eq("id", projectId);

      if (updateError) {
        throw new ProjectServiceError(
          "project_create_failed",
          "Failed to save thumbnail reference.",
          500,
        );
      }

      // 桶已私有化：必须签名，public URL 会 403。
      // 刚上传完就签不出来 = 存储层有问题，宁可报错也不要静默存一个空 URL。
      const { data: urlData, error: signError } = await client.storage
        .from(THUMBNAIL_BUCKET)
        .createSignedUrl(objectPath, THUMBNAIL_URL_TTL_SECONDS);
      if (signError || !urlData?.signedUrl) {
        throw new ProjectServiceError(
          "project_create_failed",
          `Failed to sign thumbnail: ${signError?.message ?? "no url"}`,
          500,
        );
      }

      return { thumbnailUrl: urlData.signedUrl };
    },

    async updateProject(user, projectId, input) {
      const client = options.createUserClient(user.accessToken);

      const payload: Record<string, unknown> = {};
      if (input.brand_kit_id !== undefined)
        payload.brand_kit_id = input.brand_kit_id;
      if (input.name !== undefined) payload.name = input.name;
      if (input.style_prompt !== undefined)
        payload.style_prompt = input.style_prompt;

      if (Object.keys(payload).length === 0) {
        return;
      }

      // 之前用 count 判断「有没有改到行」，但 supabase-js 只有在传 { count } 时
      // 才会请求计数，不传就恒为 null → count === 0 永不成立 → 改别人的/不存在的
      // 项目也回 204。改成 select 回读判定。
      const { data: updatedRows, error: updateError } = await client
        .from("projects")
        .update(payload)
        .eq("id", projectId)
        .select("id");
      const count = updatedRows?.length ?? 0;

      if (updateError) {
        throw new ProjectServiceError(
          "project_update_failed",
          PROJECT_UPDATE_FAILED_MESSAGE,
          500,
        );
      }

      if (count === 0) {
        throw new ProjectServiceError(
          "project_not_found",
          PROJECT_NOT_FOUND_MESSAGE,
          404,
        );
      }
    },
  };
}

async function ensureFoundation(
  viewerService: ViewerService,
  user: AuthenticatedUser,
  errorCode: "project_create_failed" | "project_query_failed",
) {
  try {
    await viewerService.ensureViewer(user);
  } catch (error) {
    if (error instanceof BootstrapError) {
      throw new ProjectServiceError(
        errorCode,
        errorCode === "project_create_failed"
          ? PROJECT_CREATE_FAILED_MESSAGE
          : PROJECT_QUERY_FAILED_MESSAGE,
        500,
      );
    }
    throw error;
  }
}

async function resolvePersonalWorkspace(
  client: UserSupabaseClient,
  userId: string,
  errorCode: "project_create_failed" | "project_query_failed",
) {
  const { data, error } = await client
    .from("workspaces")
    .select("id, name, type, owner_user_id")
    .eq("owner_user_id", userId)
    .eq("type", "personal")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    throw new ProjectServiceError(
      errorCode,
      errorCode === "project_create_failed"
        ? PROJECT_CREATE_FAILED_MESSAGE
        : PROJECT_QUERY_FAILED_MESSAGE,
      500,
    );
  }

  return {
    id: data.id,
    name: data.name,
    ownerUserId: data.owner_user_id,
    type: data.type,
  } as const;
}

function mapProjectCreateError(error: { code?: string; message?: string }) {
  if (error.code === "23505") {
    return new ProjectServiceError(
      "project_slug_taken",
      PROJECT_SLUG_TAKEN_MESSAGE,
      409,
    );
  }

  return new ProjectServiceError(
    "project_create_failed",
    PROJECT_CREATE_FAILED_MESSAGE,
    500,
  );
}

function mapProjectSummary(options: {
  canvas: {
    id: string;
    is_primary: boolean;
    name: string;
  };
  project: {
    created_at: string;
    description: string | null;
    id: string;
    name: string;
    slug: string;
    updated_at: string;
  };
  thumbnailUrl?: string | null;
  workspace: {
    id: string;
    name: string;
    ownerUserId: string;
    type: "personal" | "team";
  };
}): ProjectSummary {
  return {
    createdAt: options.project.created_at,
    description: options.project.description,
    id: options.project.id,
    name: options.project.name,
    primaryCanvas: {
      id: options.canvas.id,
      isPrimary: options.canvas.is_primary,
      name: options.canvas.name,
    },
    slug: options.project.slug,
    ...(options.thumbnailUrl ? { thumbnailUrl: options.thumbnailUrl } : {}),
    updatedAt: options.project.updated_at,
    workspace: {
      id: options.workspace.id,
      name: options.workspace.name,
      ownerUserId: options.workspace.ownerUserId,
      type: options.workspace.type,
    },
  };
}

function normalizeDescription(description: string | undefined) {
  const normalized = description?.trim();
  return normalized || null;
}

function slugify(value: string) {
  const base = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const suffix = Math.random().toString(36).slice(2, 8);
  return base ? `${base}-${suffix}` : `project-${suffix}`;
}

/**
 * 缩略图每次列表都现签，所以 TTL 不必很长；桶一旦私有化，
 * getPublicUrl 给的链接会直接 403（这正是之前品牌套件裂图的同一个坑）。
 */
/**
 * 没有缩略图的项目在列表里就是一个灰块 —— 老项目、以及从没导出过的项目都长这样。
 * 这里退一步：直接拿主画布内容里第一张图的存储地址签名当封面用。
 * 不回填数据库，也不渲染新图，纯读；拿不到就还是 null，别假装有。
 */
const MAX_COVER_LOOKUPS = 12;

async function resolveCoverFallbackUrls(
  client: UserSupabaseClient,
  canvasIds: string[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const ids = canvasIds.slice(0, MAX_COVER_LOOKUPS);
  if (ids.length === 0) return result;

  const { data, error } = await client
    .from("canvases")
    .select("id, content")
    .in("id", ids);
  if (error || !data) return result;

  for (const row of data) {
    const files = (row.content as { files?: Record<string, unknown> })?.files ?? {};
    for (const fileData of Object.values(files)) {
      const record = fileData as { dataURL?: string; storageUrl?: string };
      if (record.storageUrl) {
        result.set(row.id as string, record.storageUrl);
        break;
      }
      const marker = record.dataURL;
      if (!marker?.startsWith("oss://")) continue;
      const ref = marker.slice("oss://".length);
      const slash = ref.indexOf("/");
      if (slash <= 0) continue;
      const { data: signed } = await client.storage
        .from(ref.slice(0, slash))
        .createSignedUrl(ref.slice(slash + 1), THUMBNAIL_URL_TTL_SECONDS);
      if (signed?.signedUrl) {
        result.set(row.id as string, signed.signedUrl);
        break;
      }
    }
  }
  return result;
}

async function generateThumbnailUrls(
  client: UserSupabaseClient,
  projects: Array<{ id: string; thumbnail_path: string | null }>,
): Promise<Map<string, string>> {
  const urlMap = new Map<string, string>();
  if (projects.length === 0) return urlMap;

  await Promise.all(
    projects.map(async (project) => {
      if (!project.thumbnail_path) return;
      const { data } = await client.storage
        .from(THUMBNAIL_BUCKET)
        .createSignedUrl(project.thumbnail_path, THUMBNAIL_URL_TTL_SECONDS);
      if (data?.signedUrl) urlMap.set(project.id, data.signedUrl);
    }),
  );

  return urlMap;
}
