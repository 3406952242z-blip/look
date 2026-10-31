import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import { runDesignResearch } from "../agent/tools/design-research.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import {
  type ResearchService,
  ResearchServiceError,
} from "../features/research/research-service.js";
import type {
  RequestAuthenticator,
  UserSupabaseClient,
} from "../supabase/user.js";

const connectorCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().url(),
  kind: z.enum(["web", "notion", "feishu"]).default("web"),
});
const researchSchema = z.object({
  query: z.string().trim().min(1).max(500),
  sources: z.array(z.string().trim().url()).max(20).default([]),
  maxResults: z.number().int().min(1).max(10).default(5),
  projectId: z.string().uuid().optional(),
});

export async function registerResearchRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    createUserClient: (accessToken: string) => UserSupabaseClient;
    researchService: ResearchService;
    viewerService: ViewerService;
  },
) {
  app.get("/api/connectors", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      return reply.send({
        connectors: await options.researchService.listConnectors(user),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/connectors", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      const input = connectorCreateSchema.parse(request.body);
      const viewer = await options.viewerService.ensureViewer(user);
      const connector = await options.researchService.createConnector(user, {
        workspaceId: viewer.workspace.id,
        ...input,
      });
      return reply.code(201).send({ connector });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete("/api/connectors/:connectorId", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      const { connectorId } = request.params as { connectorId: string };
      await options.researchService.deleteConnector(
        user,
        z.string().uuid().parse(connectorId),
      );
      return reply.code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/connectors/:connectorId/test", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      const { connectorId } = request.params as { connectorId: string };
      const result = await options.researchService.testConnector(
        user,
        z.string().uuid().parse(connectorId),
      );
      return reply.code(result.ok ? 200 : 422).send(result);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/design-research", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      const input = researchSchema.parse(request.body);
      const report = await runDesignResearch(input, {
        accessToken: user.accessToken,
        userId: user.id,
        createUserClient: options.createUserClient,
        ...(input.projectId ? { projectId: input.projectId } : {}),
      });
      return reply.code(report.results.length > 0 ? 200 : 422).send({ report });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete("/api/research-reports/:reportId", async (request, reply) => {
    try {
      const user = await requireUser(request, reply, options.auth);
      if (!user) return;
      const { reportId } = request.params as { reportId: string };
      await options.researchService.deleteReport(
        user,
        z.string().uuid().parse(reportId),
      );
      return reply.code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get(
    "/api/projects/:projectId/research-reports",
    async (request, reply) => {
      try {
        const user = await requireUser(request, reply, options.auth);
        if (!user) return;
        const { projectId } = request.params as { projectId: string };
        const reports = await options.researchService.listReports(
          user,
          z.string().uuid().parse(projectId),
        );
        return reply.send({ reports });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
}

async function requireUser(
  request: Parameters<RequestAuthenticator["authenticate"]>[0],
  reply: FastifyReply,
  auth: RequestAuthenticator,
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

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof z.ZodError) {
    return reply.code(400).send({
      error: {
        code: "invalid_request",
        message: error.issues[0]?.message ?? "Invalid request.",
      },
    });
  }
  if (error instanceof ResearchServiceError) {
    return reply
      .code(error.statusCode)
      .send({ error: { code: error.code, message: error.message } });
  }
  return reply.code(500).send({
    error: {
      code: "research_query_failed",
      message:
        error instanceof Error ? error.message : "Research request failed.",
    },
  });
}
