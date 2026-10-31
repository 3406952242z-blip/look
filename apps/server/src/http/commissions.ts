import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import {
  CommissionError,
  type CommissionService,
} from "../features/commissions/commission-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

const cadenceSchema = z.enum(["once", "daily", "weekly", "monthly"]);

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(4).max(4000),
  cadence: cadenceSchema,
  aspectRatio: z.string().trim().max(12).optional(),
  brandKitId: z.string().uuid().nullish(),
  projectId: z.string().uuid().nullish(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().trim().min(4).max(4000).optional(),
  cadence: cadenceSchema.optional(),
  aspectRatio: z.string().trim().max(12).optional(),
  enabled: z.boolean().optional(),
  projectId: z.string().uuid().nullish(),
});

export async function registerCommissionRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    commissions: CommissionService;
    viewerService: ViewerService;
  },
): Promise<void> {
  const handle = (
    error: unknown,
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
  ) => {
    if (error instanceof CommissionError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    const message = error instanceof Error ? error.message : "unknown error";
    return reply
      .code(500)
      .send({ error: { code: "commission_error", message } });
  };

  app.get("/api/commissions", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    try {
      return reply
        .code(200)
        .send({ commissions: await options.commissions.list(user) });
    } catch (error) {
      return handle(error, reply);
    }
  });

  app.post("/api/commissions", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "请求无效。",
        },
      });
    }
    try {
      const viewer = await options.viewerService.ensureViewer(user);
      const commission = await options.commissions.create(user, {
        workspaceId: viewer.workspace.id,
        name: parsed.data.name,
        prompt: parsed.data.prompt,
        cadence: parsed.data.cadence,
        aspectRatio: parsed.data.aspectRatio,
        brandKitId: parsed.data.brandKitId ?? null,
        projectId: parsed.data.projectId ?? null,
      });
      return reply.code(201).send({ commission });
    } catch (error) {
      return handle(error, reply);
    }
  });

  app.patch("/api/commissions/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    const parsed = updateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "请求无效。",
        },
      });
    }
    try {
      return reply.code(200).send({
        commission: await options.commissions.update(user, id, parsed.data),
      });
    } catch (error) {
      return handle(error, reply);
    }
  });

  // Dry run: generates and audits, changes no schedule state.
  app.post("/api/commissions/:id/test", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      const result = await options.commissions.testRun(user, id);
      return reply.code(200).send(result);
    } catch (error) {
      return handle(error, reply);
    }
  });

  app.get("/api/commissions/:id/runs", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      return reply
        .code(200)
        .send({ runs: await options.commissions.runs(user, id) });
    } catch (error) {
      return handle(error, reply);
    }
  });

  app.delete("/api/commissions/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      await options.commissions.remove(user, id);
      return reply.code(204).send();
    } catch (error) {
      return handle(error, reply);
    }
  });

  // Runs synchronously: one image, usually 15-40s. Long enough to feel slow, short
  // enough that a job queue would be more machinery than the feature deserves.
  app.post("/api/commissions/:id/run", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      const result = await options.commissions.runNow(user, id);
      return reply
        .code(200)
        .send({ imageUrl: result.imageUrl, commission: result.commission });
    } catch (error) {
      return handle(error, reply);
    }
  });
}
