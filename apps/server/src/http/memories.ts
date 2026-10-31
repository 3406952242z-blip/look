import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  MemoryError,
  type MemoryService,
} from "../features/memory/memory-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

const createSchema = z.object({
  kind: z.enum(["background", "aesthetic", "collab", "asset"]),
  content: z.string().trim().min(2).max(600),
  scope: z.enum(["global", "project"]).optional(),
  projectId: z.string().uuid().nullish(),
});

const updateSchema = z.object({
  content: z.string().trim().min(2).max(600).optional(),
  kind: z.enum(["background", "aesthetic", "collab", "asset"]).optional(),
  enabled: z.boolean().optional(),
});

export async function registerMemoryRoutes(
  app: FastifyInstance,
  options: { auth: RequestAuthenticator; memories: MemoryService },
): Promise<void> {
  const fail = (
    error: unknown,
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
  ) => {
    if (error instanceof MemoryError) {
      return reply
        .code(error.statusCode)
        .send({ error: { code: error.code, message: error.message } });
    }
    const message = error instanceof Error ? error.message : "unknown error";
    return reply.code(500).send({ error: { code: "memory_error", message } });
  };

  app.get("/api/memories", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    try {
      return reply
        .code(200)
        .send({ memories: await options.memories.list(user) });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.post("/api/memories", async (request, reply) => {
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
      const memory = await options.memories.create(user, {
        kind: parsed.data.kind,
        content: parsed.data.content,
        ...(parsed.data.scope ? { scope: parsed.data.scope } : {}),
        projectId: parsed.data.projectId ?? null,
      });
      return reply.code(201).send({ memory });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.patch("/api/memories/:id", async (request, reply) => {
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
      return reply
        .code(200)
        .send({ memory: await options.memories.update(user, id, parsed.data) });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.delete("/api/memories/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      await options.memories.remove(user, id);
      return reply.code(204).send();
    } catch (error) {
      return fail(error, reply);
    }
  });
}
