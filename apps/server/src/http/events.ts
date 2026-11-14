// @analytics — 接收前端批量埋点事件。
//
// 设计取舍：
// - 走服务端而不是让浏览器直连 Supabase：少一次 CORS/RLS 调试，且能统一补
//   workspace_id（浏览器不知道自己的 workspace）。
// - 批量 + 失败静默：埋点永远不能影响主流程，任何错误都回 204。
// - 未登录也收（落地页浏览有意义），但 user_id 必须为 null。

import type { FastifyInstance } from "fastify";

import type { Json } from "@loomic/shared";
import { z } from "zod";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { AdminSupabaseClient } from "../supabase/admin.js";
import type { RequestAuthenticator } from "../supabase/user.js";

const eventSchema = z.object({
  name: z.string().min(1).max(64),
  path: z.string().max(512).optional(),
  sessionKey: z.string().max(64).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});

const batchSchema = z.object({
  events: z.array(eventSchema).min(1).max(25),
});

export function registerEventRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    admin?: AdminSupabaseClient;
    viewerService?: ViewerService;
  },
): void {
  app.post("/api/events", async (request, reply) => {
    // 埋点失败绝不影响用户体验：任何异常都回 204。
    try {
      if (!options.admin) return reply.code(204).send();

      const parsed = batchSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(204).send();

      const user = await options.auth.authenticate(request).catch(() => null);

      let workspaceId: string | null = null;
      if (user && options.viewerService) {
        try {
          const viewer = await options.viewerService.ensureViewer(user);
          workspaceId = viewer.workspace.id;
        } catch {
          workspaceId = null;
        }
      }

      const rows = parsed.data.events.map((e) => ({
        user_id: user?.id ?? null,
        workspace_id: workspaceId,
        session_key: e.sessionKey ?? null,
        name: e.name,
        props: (e.props ?? {}) as Json,
        path: e.path ?? null,
      }));

      await options.admin.from("analytics_events").insert(rows);

      return reply.code(204).send();
    } catch {
      return reply.code(204).send();
    }
  });
}
