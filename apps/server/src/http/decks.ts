// P2 Pitch Deck：把画布内容组装成网页 Deck 后存到 storage，返回可打开的 URL
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  applicationErrorResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import { createAdminSupabaseClient } from "../supabase/admin.js";
import type { RequestAuthenticator } from "../supabase/user.js";

const createDeckSchema = z.object({
  name: z.string().min(1).max(160),
  /** Self-contained HTML document (images embedded as data URLs). */
  html: z.string().min(40),
});

export async function registerDeckRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    uploadService: UploadService;
    viewerService: ViewerService;
  },
) {
  app.post(
    "/api/decks",
    { bodyLimit: 60 * 1024 * 1024 },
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
      let payload: z.infer<typeof createDeckSchema>;
      try {
        payload = createDeckSchema.parse(request.body);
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
        const fileName = `deck-${Date.now()}.html`;
        const result = await options.uploadService.uploadFile(user, {
          bucket: "project-assets",
          fileName,
          fileBuffer: Buffer.from(payload.html, "utf8"),
          mimeType: "text/html",
          workspaceId: viewer.workspace.id,
        });
        return reply.code(201).send({
          url: result.url,
          assetId: result.asset.id,
          path: result.asset.objectPath,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to save deck.";
        return reply.code(500).send(
          applicationErrorResponseSchema.parse({
            error: { code: "deck_create_failed", message },
          }),
        );
      }
    },
  );

  // Supabase storage serves text/html objects as text/plain on public/signed URLs
  // (XSS mitigation), so the deck HTML is streamed through our own server with the
  // right header. "Knowing the uuid is the capability" was the old assumption; it
  // does not hold — asset ids show up in canvas content, downloads and logs. Now the
  // caller must be signed in and the asset must belong to their workspace.
  app.get("/api/decks/view/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return reply.code(400).send({ error: "invalid id" });
    }
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      const viewer = await options.viewerService.ensureViewer(user);

      const admin = createAdminSupabaseClient(loadServerEnv());
      const { data: row, error } = await admin
        .from("asset_objects")
        .select("object_path, bucket, workspace_id")
        .eq("id", id)
        .maybeSingle();
      if (
        !error &&
        row &&
        row.workspace_id &&
        row.workspace_id !== viewer.workspace.id
      ) {
        return reply.code(404).send({ error: "deck not found" });
      }
      if (error || !row)
        return reply.code(404).send({ error: "deck not found" });
      const { data: blob, error: dlError } = await admin.storage
        .from(row.bucket)
        .download(row.object_path);
      if (dlError || !blob)
        return reply.code(404).send({ error: "deck blob not found" });
      return reply
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", "sandbox allow-scripts")
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "private, max-age=300")
        .send(Buffer.from(await blob.arrayBuffer()));
    } catch {
      return reply.code(500).send({ error: "deck view failed" });
    }
  });
}
