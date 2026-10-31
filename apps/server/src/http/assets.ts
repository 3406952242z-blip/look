import type { FastifyInstance, FastifyReply } from "fastify";
import sharp from "sharp";

import {
  type AssetLibraryService,
  AssetLibraryServiceError,
  type AssetSource,
} from "../features/assets/asset-library-service.js";
import {
  compositeBackground,
  removeNearWhiteBackground,
  upscaleImage,
} from "../features/assets/image-tools.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import { insertImageElement } from "../features/canvas/canvas-element-writer.js";
import type {
  RequestAuthenticator,
  UserSupabaseClient,
} from "../supabase/user.js";

const MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);
const TOOLS = new Set(["upscale", "remove-background", "mockup"]);

type AssetRouteOptions = {
  auth: RequestAuthenticator;
  assets: AssetLibraryService;
  createUserClient: (accessToken: string) => UserSupabaseClient;
  viewerService: ViewerService;
};

type ToolBody = {
  assetId?: string;
  tool?: string;
  scale?: 2 | 4;
  threshold?: number;
  feather?: number;
  background?:
    | { type: "solid"; color: string }
    | {
        type: "gradient";
        startColor: string;
        endColor: string;
        angle?: number;
      };
};

export async function registerAssetRoutes(
  app: FastifyInstance,
  options: AssetRouteOptions,
) {
  app.get<{ Querystring: { q?: string; tag?: string; source?: AssetSource } }>(
    "/api/assets",
    async (request, reply) => {
      try {
        const user = await requireUser(request, options.auth, reply);
        if (!user) return;
        const assets = await options.assets.list(user, {
          ...(request.query.q ? { query: request.query.q } : {}),
          ...(request.query.tag ? { tag: request.query.tag } : {}),
          ...(request.query.source ? { source: request.query.source } : {}),
        });
        return reply.send({ assets });
      } catch (error) {
        return sendAssetError(error, reply);
      }
    },
  );

  app.post("/api/assets/upload", async (request, reply) => {
    try {
      const user = await requireUser(request, options.auth, reply);
      if (!user) return;
      const file = await request.file();
      if (!file || !MIME_TYPES.has(file.mimetype)) {
        return reply.code(400).send({
          error: {
            code: "asset_operation_failed",
            message: "Upload a PNG, JPEG, WebP, GIF, or SVG image.",
          },
        });
      }
      const buffer = await file.toBuffer();
      const viewer = await options.viewerService.ensureViewer(user);
      const metadata = await sharp(buffer).metadata();
      const tags = readTags(file.fields.tags);
      const projectId = readField(file.fields.projectId);
      const asset = await options.assets.createFromBuffer(user, {
        workspaceId: viewer.workspace.id,
        ...(projectId ? { projectId } : {}),
        name: file.filename,
        source: "upload",
        mimeType: file.mimetype,
        buffer,
        tags,
        ...(metadata.width ? { width: metadata.width } : {}),
        ...(metadata.height ? { height: metadata.height } : {}),
      });
      return reply.code(201).send({ asset });
    } catch (error) {
      return sendAssetError(error, reply);
    }
  });

  app.patch<{ Params: { assetId: string }; Body: { tags?: string[] } }>(
    "/api/assets/:assetId/tags",
    async (request, reply) => {
      try {
        const user = await requireUser(request, options.auth, reply);
        if (!user) return;
        const asset = await options.assets.updateTags(
          user,
          request.params.assetId,
          request.body?.tags ?? [],
        );
        return reply.send({ asset });
      } catch (error) {
        return sendAssetError(error, reply);
      }
    },
  );

  app.delete<{ Params: { assetId: string } }>(
    "/api/assets/:assetId",
    async (request, reply) => {
      try {
        const user = await requireUser(request, options.auth, reply);
        if (!user) return;
        await options.assets.delete(user, request.params.assetId);
        return reply.code(204).send();
      } catch (error) {
        return sendAssetError(error, reply);
      }
    },
  );

  app.post<{ Body: ToolBody }>("/api/assets/tools", async (request, reply) => {
    try {
      const user = await requireUser(request, options.auth, reply);
      if (!user) return;
      const body = request.body ?? {};
      if (!body.assetId || !body.tool || !TOOLS.has(body.tool)) {
        return reply.code(400).send({
          error: {
            code: "asset_operation_failed",
            message: "assetId and a supported tool are required.",
          },
        });
      }
      const source = await options.assets.get(user, body.assetId);
      if (!source.url) throw new Error("Source asset URL is unavailable.");
      const response = await fetch(source.url);
      if (!response.ok)
        throw new Error(`Unable to read source asset (${response.status}).`);
      const input = Buffer.from(await response.arrayBuffer());
      const inputMetadata = await sharp(input).metadata();
      const inputStats = await sharp(input).ensureAlpha().stats();
      if (
        body.tool === "mockup" &&
        (!inputMetadata.hasAlpha || inputStats.channels[3]?.min === 255)
      ) {
        return reply.code(400).send({
          error: {
            code: "asset_operation_failed",
            message:
              "换背景/样机需要带透明像素的主体 PNG。请先运行去近白背景，或上传带透明边缘的 PNG。",
          },
        });
      }
      let output: Buffer;
      let name: string;
      if (body.tool === "upscale") {
        const scale = body.scale === 4 ? 4 : 2;
        output = await upscaleImage(input, scale);
        name = `${stripExtension(source.name)}-${scale}x.png`;
      } else if (body.tool === "remove-background") {
        output = await removeNearWhiteBackground(input, {
          ...(body.threshold !== undefined
            ? { threshold: body.threshold }
            : {}),
          ...(body.feather !== undefined ? { feather: body.feather } : {}),
        });
        name = `${stripExtension(source.name)}-transparent.png`;
      } else {
        const background = body.background ?? {
          type: "gradient",
          startColor: "#18233e",
          endColor: "#e77954",
          angle: 135,
        };
        output = await compositeBackground(input, background);
        name = `${stripExtension(source.name)}-mockup.png`;
      }
      const metadata = await sharp(output).metadata();
      const asset = await options.assets.createFromBuffer(user, {
        workspaceId: await resolveWorkspaceId(options.viewerService, user),
        ...(source.projectId ? { projectId: source.projectId } : {}),
        name,
        source: "tool",
        mimeType: "image/png",
        buffer: output,
        tags: [...source.tags, body.tool],
        ...(metadata.width ? { width: metadata.width } : {}),
        ...(metadata.height ? { height: metadata.height } : {}),
        metadata: { tool: body.tool, sourceAssetId: source.id },
      });
      return reply.code(201).send({ asset });
    } catch (error) {
      return sendAssetError(error, reply);
    }
  });

  app.post<{ Params: { assetId: string }; Body: { canvasId?: string } }>(
    "/api/assets/:assetId/insert",
    async (request, reply) => {
      try {
        const user = await requireUser(request, options.auth, reply);
        if (!user) return;
        if (!request.body?.canvasId)
          return reply.code(400).send({
            error: {
              code: "asset_operation_failed",
              message: "canvasId is required.",
            },
          });
        const asset = await options.assets.get(user, request.params.assetId);
        const client = options.createUserClient(user.accessToken);
        const inserted = await insertImageElement(client, {
          canvasId: request.body.canvasId,
          objectPath: asset.objectPath,
          bucket: asset.bucket,
          width: asset.width ?? 1024,
          height: asset.height ?? 1024,
          mimeType: asset.mimeType ?? "image/png",
          title: asset.name,
          provenance: { source: "global-asset-library" },
        });
        return reply.send({ ok: true, elementId: inserted.elementId });
      } catch (error) {
        return sendAssetError(error, reply);
      }
    },
  );
}

async function requireUser(
  request: any,
  auth: RequestAuthenticator,
  reply: FastifyReply,
) {
  const user = await auth.authenticate(request);
  if (!user) {
    reply.code(401).send({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    });
    return null;
  }
  return user;
}

async function resolveWorkspaceId(
  viewerService: ViewerService,
  user: Parameters<ViewerService["ensureViewer"]>[0],
) {
  const viewer = await viewerService.ensureViewer(user);
  return viewer.workspace.id;
}

function sendAssetError(error: unknown, reply: FastifyReply) {
  if (error instanceof AssetLibraryServiceError) {
    return reply
      .code(error.statusCode)
      .send({ error: { code: error.code, message: error.message } });
  }
  const message =
    error instanceof Error ? error.message : "Asset operation failed.";
  return reply
    .code(500)
    .send({ error: { code: "asset_operation_failed", message } });
}

function readField(field: unknown): string | undefined {
  return typeof field === "object" && field !== null && "value" in field
    ? String((field as { value: unknown }).value)
    : undefined;
}

function readTags(field: unknown): string[] {
  const value = readField(field);
  return value
    ? value
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 30)
    : [];
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "asset";
}
