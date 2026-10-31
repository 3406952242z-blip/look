import type { FastifyInstance } from "fastify";

import type { CanvaService } from "../features/canva/canva-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

/**
 * 可画连接器路由。
 *
 * 令牌只能通过 OAuth 或手动粘贴进入服务端，**不进前端存储**：
 * 前端只负责"连没连 / 什么时候过期"，令牌本身留在服务端表里（列级权限已收紧）。
 */
export function registerCanvaRoutes(
  app: FastifyInstance,
  options: { auth: RequestAuthenticator; canva: CanvaService },
) {
  app.get("/api/integrations/canva/status", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    return options.canva.status(user.id);
  });

  app.post("/api/integrations/canva/connect", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const body = (request.body ?? {}) as {
      accessToken?: string;
      refreshToken?: string;
      expiresAt?: string;
      scope?: string;
    };
    if (!body.accessToken || body.accessToken.length < 20) {
      return reply.code(400).send({ error: "access_token_required" });
    }
    await options.canva.connect(
      user.id,
      {
        accessToken: body.accessToken,
        refreshToken: body.refreshToken ?? null,
        expiresAt: body.expiresAt ?? null,
      },
      body.scope ?? null,
    );
    return { connected: true };
  });

  app.post("/api/integrations/canva/disconnect", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    return options.canva.disconnect(user.id);
  });

  app.get("/api/integrations/canva/designs", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { query } = request.query as { query?: string };
    try {
      const designs = await options.canva.designs(user.id, query);
      return { designs };
    } catch (error) {
      const code = (error as { code?: string }).code ?? "api_error";
      reply.code(code === "not_connected" ? 409 : 502);
      return { error: code, message: (error as Error).message.slice(0, 200) };
    }
  });

  /** 分层：可画设计 → PSD 字节直接下载（文字是可编辑文字层） */
  app.post("/api/integrations/canva/layer", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const body = (request.body ?? {}) as { designId?: string };
    if (!body.designId) return reply.code(400).send({ error: "design_id_required" });
    try {
      const psd = await options.canva.layerDesign(user.id, body.designId);
      reply
        .header("content-type", "image/vnd.adobe.photoshop")
        .header("x-layer-count", String(psd.layers))
        .header("x-text-layers", String(psd.textLayers))
        .header("x-image-layers", String(psd.imageLayers))
        .header("x-shape-layers", String(psd.shapeLayers))
        .header("x-skipped", String(psd.skipped));
      return reply.send(psd.buffer);
    } catch (error) {
      const code = (error as { code?: string }).code ?? "api_error";
      reply.code(code === "not_connected" ? 409 : 502);
      return { error: code, message: (error as Error).message.slice(0, 200) };
    }
  });
}
