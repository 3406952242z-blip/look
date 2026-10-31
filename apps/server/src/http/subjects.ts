// P1 主体库：把产品/人物图存为主体，生成时作为参考图锁定外观
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  applicationErrorResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import type {
  AuthenticatedUser,
  RequestAuthenticator,
} from "../supabase/user.js";

const SUBJECT_CATEGORIES = ["product", "character", "other"] as const;

const createSubjectSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.enum(SUBJECT_CATEGORIES).optional(),
  /** PNG/JPEG data URL of the subject image */
  imageDataUrl: z.string().startsWith("data:"),
});

function dataUrlToBuffer(dataUrl: string): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error("Invalid data URL");
  const mimeType = match[1]!;
  const ext =
    mimeType === "image/webp"
      ? "webp"
      : mimeType === "image/jpeg"
        ? "jpg"
        : "png";
  return { buffer: Buffer.from(match[2]!, "base64"), mimeType, ext };
}

export async function registerSubjectsRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    uploadService: UploadService;
    viewerService: ViewerService;
  },
) {
  // List subjects with resolvable URLs
  app.get("/api/subjects", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send(
        unauthenticatedErrorResponseSchema.parse({
          error: {
            code: "unauthorized",
            message: "Missing or invalid bearer token.",
          },
        }),
      );
    }
    try {
      const viewer = await options.viewerService.ensureViewer(user);
      const rows = await listSubjectsWithUrl(
        user,
        viewer.workspace.id,
        options,
      );
      return reply.code(200).send({ subjects: rows });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to list subjects.";
      return reply.code(500).send(
        applicationErrorResponseSchema.parse({
          error: { code: "subject_query_failed", message },
        }),
      );
    }
  });

  // Create subject from a data URL image
  app.post(
    "/api/subjects",
    { bodyLimit: 30 * 1024 * 1024 },
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) {
        return reply.code(401).send(
          unauthenticatedErrorResponseSchema.parse({
            error: {
              code: "unauthorized",
              message: "Missing or invalid bearer token.",
            },
          }),
        );
      }
      let payload: z.infer<typeof createSubjectSchema>;
      try {
        payload = createSubjectSchema.parse(request.body);
      } catch {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "invalid_request",
              message: "Invalid request body.",
            },
          }),
        );
      }
      try {
        const viewer = await options.viewerService.ensureViewer(user);
        const { buffer, mimeType, ext } = dataUrlToBuffer(payload.imageDataUrl);
        const fileName = `subject-${Date.now()}.${ext}`;
        const result = await options.uploadService.uploadFile(user, {
          bucket: "project-assets",
          fileName,
          fileBuffer: buffer,
          mimeType,
          workspaceId: viewer.workspace.id,
        });
        const row = await insertSubjectRow(
          user.accessToken,
          user.id,
          viewer.workspace.id,
          {
            name: payload.name,
            category: payload.category ?? "other",
            assetId: result.asset.id,
          },
        );
        return reply.code(201).send({
          subject: { ...row, url: result.url },
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to create subject.";
        return reply.code(500).send(
          applicationErrorResponseSchema.parse({
            error: { code: "subject_create_failed", message },
          }),
        );
      }
    },
  );

  // Delete a subject
  app.delete("/api/subjects/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send(
        unauthenticatedErrorResponseSchema.parse({
          error: {
            code: "unauthorized",
            message: "Missing or invalid bearer token.",
          },
        }),
      );
    }
    const { id } = request.params as { id: string };
    try {
      await deleteSubjectRow(user.accessToken, user.id, id);
      return reply.code(200).send({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to delete subject.";
      return reply.code(500).send(
        applicationErrorResponseSchema.parse({
          error: { code: "subject_delete_failed", message },
        }),
      );
    }
  });
}

import { loadServerEnv } from "../config/env.js";
// The route handlers don't carry a raw user client, so subjects resolve one
// lazily from the shared supabase user-client factory (env-driven).
import { createUserSupabaseClientFactory } from "../supabase/user.js";

const getUserClient = (() => {
  let factory: ((token: string) => any) | null = null;
  return (token: string) => {
    if (!factory) factory = createUserSupabaseClientFactory(loadServerEnv());
    return factory(token);
  };
})();

async function insertSubjectRow(
  accessToken: string,
  userId: string,
  workspaceId: string,
  input: { name: string; category: string; assetId: string },
) {
  const client = getUserClient(accessToken);
  const { data, error } = await client
    .from("subject_assets")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      name: input.name,
      category: input.category,
      asset_id: input.assetId,
    })
    .select("id, name, category, asset_id, created_at")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function deleteSubjectRow(
  accessToken: string,
  userId: string,
  id: string,
) {
  const client = getUserClient(accessToken);
  const { error } = await client
    .from("subject_assets")
    .delete()
    .eq("id", id)
    .eq("created_by", userId);
  if (error) throw new Error(error.message);
}

async function listSubjectsWithUrl(
  user: AuthenticatedUser,
  workspaceId: string,
  deps: { uploadService: UploadService },
) {
  const client = getUserClient(user.accessToken);
  const { data, error } = await client
    .from("subject_assets")
    .select("id, name, category, asset_id, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const withUrls = await Promise.all(
    rows.map(async (r: any) => {
      try {
        const url = await deps.uploadService.getAssetUrl(user, r.asset_id);
        return { ...r, url };
      } catch {
        return { ...r, url: null };
      }
    }),
  );
  return withUrls;
}
