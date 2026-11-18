import type { FastifyInstance, FastifyReply } from "fastify";

import {
  applicationErrorResponseSchema,
  marketplaceInstallRequestSchema,
  skillDetailResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import {
  MarketplaceError,
  getMarketplaceDetail,
  installFromMarketplace,
  searchMarketplace,
} from "../features/skills/marketplace-service.js";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import {
  PublishError,
  installPublished,
  listPublished,
  publishSkill,
  unpublishSkill,
} from "../features/skills/publish-service.js";
import type {
  RequestAuthenticator,
  UserSupabaseClient,
} from "../supabase/user.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const untypedFrom = (client: UserSupabaseClient, table: string) =>
  (client as any).from(table);

// ---------------------------------------------------------------------------
// Skill row mappers (duplicated from skills.ts to avoid circular imports)
// ---------------------------------------------------------------------------

type SkillRow = {
  id: string;
  name: string;
  slug: string;
  description: string;
  author: string;
  version: string;
  license: string | null;
  category: string;
  icon_name: string | null;
  cover_url: string | null;
  usage_count: number;
  favorite_count: number;
  source: string;
  skill_content: string;
  metadata: Record<string, unknown> | null;
  is_featured: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  source_url: string | null;
  package_name: string | null;
};

type SkillFileRow = {
  id: string;
  skill_id: string;
  file_path: string;
  content: string;
  mime_type: string;
  created_at: string;
  updated_at: string;
};

function mapSkillRow(row: SkillRow) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    author: row.author,
    version: row.version,
    category: row.category,
    iconName: row.icon_name,
    coverUrl: row.cover_url ?? null,
    usageCount: row.usage_count ?? 0,
    favoriteCount: row.favorite_count ?? 0,
    source: row.source,
    isFeatured: row.is_featured,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSkillDetailRow(row: SkillRow) {
  return {
    ...mapSkillRow(row),
    license: row.license,
    skillContent: row.skill_content,
    createdBy: row.created_by,
    sourceUrl: row.source_url ?? null,
    packageName: row.package_name ?? null,
  };
}

function mapSkillFileRow(row: SkillFileRow) {
  return {
    id: row.id,
    filePath: row.file_path,
    content: row.content,
    mimeType: row.mime_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export async function registerMarketplaceRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    createUserClient: (accessToken: string) => UserSupabaseClient;
    viewerService: ViewerService;
  },
) {
  // ── 本站市场：自己人发布的技能 ────────────────────────────────────────
  // 与上面的 skills.sh 搜索并列，不互相替代：那边是开源包，这边是团队里做出来的东西。

  app.get("/api/skills/published", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);
      const viewer = await options.viewerService.ensureViewer(user);
      const { q, limit } = request.query as Record<string, string | undefined>;
      const skills = await listPublished(
        options.createUserClient(user.accessToken),
        viewer.workspace.id,
        user.id,
        { ...(q ? { q } : {}), ...(limit ? { limit: Number(limit) } : {}) },
      );
      return reply.code(200).send({ skills });
    } catch (error) {
      return handlePublishError(error, request, reply);
    }
  });

  app.post<{ Params: { id: string } }>(
    "/api/skills/:id/publish",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);
        await publishSkill(
          options.createUserClient(user.accessToken),
          request.params.id,
          user.id,
        );
        return reply.code(200).send({ published: true });
      } catch (error) {
        return handlePublishError(error, request, reply);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/skills/:id/unpublish",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);
        await unpublishSkill(
          options.createUserClient(user.accessToken),
          request.params.id,
          user.id,
        );
        return reply.code(200).send({ published: false });
      } catch (error) {
        return handlePublishError(error, request, reply);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/skills/published/:id/install",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);
        const viewer = await options.viewerService.ensureViewer(user);
        const result = await installPublished(
          options.createUserClient(user.accessToken),
          viewer.workspace.id,
          user.id,
          request.params.id,
        );
        return reply.code(200).send(result);
      } catch (error) {
        return handlePublishError(error, request, reply);
      }
    },
  );

  // GET /api/skills/marketplace/search — search skills.sh via npm registry
  app.get("/api/skills/marketplace/search", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const {
        q = "",
        page = "1",
        limit = "20",
      } = request.query as Record<string, string>;
      const result = await searchMarketplace(
        q,
        parseInt(page, 10),
        parseInt(limit, 10),
      );
      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof MarketplaceError) {
        return sendError(
          reply,
          "marketplace_search_failed",
          error.message,
          502,
        );
      }
      request.log.error({ err: error }, "marketplace search error");
      return sendError(
        reply,
        "marketplace_search_failed",
        "Marketplace search failed.",
      );
    }
  });

  // GET /api/skills/marketplace/detail — get package detail from npm registry
  app.get("/api/skills/marketplace/detail", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { name } = request.query as { name?: string };
      if (!name) {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "marketplace_detail_failed",
              message: "Package name is required (use ?name=package-name)",
            },
          }),
        );
      }
      const detail = await getMarketplaceDetail(name);
      return reply.code(200).send(detail);
    } catch (error) {
      if (error instanceof MarketplaceError) {
        const status = error.code === "package_not_found" ? 404 : 502;
        return sendError(
          reply,
          "marketplace_detail_failed",
          error.message,
          status,
        );
      }
      request.log.error({ err: error }, "marketplace detail error");
      return sendError(
        reply,
        "marketplace_detail_failed",
        "Failed to fetch package detail.",
      );
    }
  });

  // POST /api/skills/marketplace/install — install a skill from skills.sh
  app.post("/api/skills/marketplace/install", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { packageName } = marketplaceInstallRequestSchema.parse(
        request.body,
      );
      const viewer = await options.viewerService.ensureViewer(user);
      const workspaceId = viewer.workspace.id;
      const client = options.createUserClient(user.accessToken);

      // Download and parse from npm registry
      const { imported, packageName: pkgName } =
        await installFromMarketplace(packageName);
      const slug = generateSlug(imported.manifest.name);

      // Insert skill
      const { data: skillData, error: skillError } = await untypedFrom(
        client,
        "skills",
      )
        .insert({
          name: imported.manifest.name,
          slug,
          description: imported.manifest.description,
          author: imported.manifest.author ?? "unknown",
          version: imported.manifest.version ?? "1.0",
          license: imported.manifest.license ?? null,
          category: "custom",
          source: "user",
          skill_content: imported.skillContent,
          metadata: {
            ...(imported.manifest.metadata ?? {}),
            source_url: `https://www.npmjs.com/package/${packageName}`,
            package_name: pkgName,
          },
          created_by: user.id,
        })
        .select("*")
        .single();

      if (skillError) {
        request.log.error(
          { err: skillError },
          "marketplace install DB insert failed",
        );
        if (skillError.code === "23505") {
          return sendError(
            reply,
            "marketplace_install_failed",
            "This skill is already installed.",
            409,
          );
        }
        return sendError(
          reply,
          "marketplace_install_failed",
          "Failed to save marketplace skill.",
        );
      }

      // Insert files
      if (imported.files.length > 0 && skillData?.id) {
        const fileRows = imported.files.map((f) => ({
          skill_id: skillData.id,
          file_path: f.filePath,
          content: f.content,
          mime_type: f.mimeType,
        }));
        const { error: fileError } = await untypedFrom(
          client,
          "skill_files",
        ).insert(fileRows);
        if (fileError) {
          request.log.error(
            { err: fileError },
            "marketplace install file insert failed (non-fatal)",
          );
        }
      }

      // Auto-install to workspace
      if (skillData?.id) {
        await untypedFrom(client, "workspace_skills").upsert(
          {
            workspace_id: workspaceId,
            skill_id: skillData.id,
            enabled: true,
            installed_by: user.id,
          },
          { onConflict: "workspace_id,skill_id" },
        );
      }

      // Return full skill detail with files
      const { data: fileData } = await untypedFrom(client, "skill_files")
        .select("*")
        .eq("skill_id", skillData.id)
        .order("file_path", { ascending: true });

      const skill = {
        ...mapSkillDetailRow(skillData),
        files: (fileData ?? []).map(mapSkillFileRow),
      };

      return reply.code(201).send(skillDetailResponseSchema.parse({ skill }));
    } catch (error) {
      if (error instanceof MarketplaceError) {
        return sendError(
          reply,
          "marketplace_install_failed",
          error.message,
          502,
        );
      }
      request.log.error({ err: error }, "marketplace install error");
      return sendError(
        reply,
        "marketplace_install_failed",
        "Failed to install marketplace skill.",
      );
    }
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sendUnauthenticated(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

function sendError(
  reply: FastifyReply,
  code: string,
  message: string,
  statusCode = 500,
) {
  return reply.code(statusCode).send(
    applicationErrorResponseSchema.parse({
      error: { code, message },
    }),
  );
}

function handlePublishError(
  error: unknown,
  request: { log: { error: (obj: unknown, msg?: string) => void } },
  reply: FastifyReply,
) {
  if (error instanceof PublishError) {
    // 共享错误码是枚举，新域的错误码进不去 —— 对外用 application_error 承载，
    // 具体原因放在 message 里（否则响应体 schema 校验失败，用户只会看到 502）
    // 只有 skill_not_found 在共享错误码枚举里；其余一律用 application_error 承载，
    // 具体原因在 message 里。否则响应体过不了 schema 校验，用户看到的是 502。
    const code =
      error.code === "skill_not_found"
        ? "skill_not_found"
        : "application_error";
    return sendError(reply, code as never, error.message, error.status);
  }
  request.log.error({ err: error }, "skill publishing error");
  return sendError(reply, "publish_failed", "技能市场操作失败，请稍后重试。");
}
