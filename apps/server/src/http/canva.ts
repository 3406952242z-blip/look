import type { FastifyInstance } from "fastify";

import type { CanvaService } from "../features/canva/canva-service.js";
import type { CanvasService } from "../features/canvas/canvas-service.js";
import {
  type CanvasFileRecord,
  type PsdElement,
  buildPsd,
} from "../features/export/psd-export.js";
import { hydrateCanvasFiles } from "../features/export/hydrate-files.js";
import type { RequestAuthenticator } from "../supabase/user.js";

/**
 * 可画连接器路由。
 *
 * 令牌只能通过 OAuth 或手动粘贴进入服务端，**不进前端存储**：
 * 前端只负责"连没连 / 什么时候过期"，令牌本身留在服务端表里（列级权限已收紧）。
 */
/**
 * 可画的失败分两类，别混成一锅：
 * - 用户能自己修的（没连、令牌过期）→ 409 + 一句中文指路，界面能直接把「重新粘贴令牌」摆出来
 * - 对面的问题（可画 5xx / 网络）→ 502，跟用户的操作无关
 */
const CANVA_FIXABLE = new Set(["not_connected", "token_expired", "unauthorized"]);

function canvaFailureStatus(error: unknown): number {
  const code = (error as { code?: string }).code ?? "";
  return CANVA_FIXABLE.has(code) ? 409 : 502;
}

function canvaFailureBody(error: unknown): { code: string; message: string } {
  const code = (error as { code?: string }).code ?? "api_error";
  if (code === "not_connected") return { code, message: "还没连可画，先粘贴一个访问令牌" };
  if (code === "token_expired" || code === "unauthorized")
    return { code, message: "可画令牌已失效，重新去开发者后台拿一个再粘贴进来" };
  return { code, message: String((error as Error)?.message ?? "canva_error").slice(0, 200) };
}

export function registerCanvaRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    canva: CanvaService;
    canvasService: CanvasService;
  },
) {
  app.get("/api/integrations/canva/status", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    return options.canva.status(user.id);
  });

  app.post("/api/integrations/canva/connect", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    const body = (request.body ?? {}) as {
      accessToken?: string;
      refreshToken?: string;
      expiresAt?: string;
      scope?: string;
    };
    if (!body.accessToken || body.accessToken.length < 20) {
      return reply.code(400).send({
        error: {
          code: "access_token_required",
          message: "access_token_required",
        },
      });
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
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    return options.canva.disconnect(user.id);
  });

  app.get("/api/integrations/canva/designs", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    const { query } = request.query as { query?: string };
    try {
      const designs = await options.canva.designs(user.id, query);
      return { designs };
    } catch (error) {
      reply.code(canvaFailureStatus(error));
      return { error: canvaFailureBody(error) };
    }
  });

  /** 分层：可画设计 → PSD 字节直接下载（文字是可编辑文字层） */
  app.post("/api/integrations/canva/layer", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    const body = (request.body ?? {}) as { designId?: string };
    if (!body.designId)
      return reply.code(400).send({
        error: { code: "design_id_required", message: "design_id_required" },
      });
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
      reply.code(canvaFailureStatus(error));
      return { error: canvaFailureBody(error) };
    }
  });
  /**
   * 反向：把画布导出成分层 PSD，直接推进可画，变成可编辑设计。
   * 客户没有 Photoshop 也能改字改图 —— 这才是"交付"在很多团队里的真实形态。
   */
  app.post("/api/integrations/canva/push", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "unauthorized" } });
    const body = (request.body ?? {}) as { canvasId?: string; title?: string };
    if (!body.canvasId)
      return reply.code(400).send({
        error: { code: "canvas_id_required", message: "canvas_id_required" },
      });
    try {
      // 先确认连接可用，再花时间拼 PSD：不然用户要等一整套导出才看到"令牌过期"
      const connection = await options.canva.status(user.id);
      if (!connection.connected) {
        return reply.code(409).send({
          error: { code: "not_connected", message: "canva not connected" },
        });
      }
      const canvas = await options.canvasService.getCanvas(user, body.canvasId);
      const content = (canvas?.content ?? {}) as {
        elements?: PsdElement[];
        files?: CanvasFileRecord;
        appState?: { viewBackgroundColor?: string };
      };
      const psd = await buildPsd({
        elements: content.elements ?? [],
        files: await hydrateCanvasFiles(content.files),
        background: content.appState?.viewBackgroundColor ?? "#ffffff",
        compress: true,
      });
      if (psd.buffer.length === 0) {
        return reply.code(400).send({
          error: { code: "nothing_to_push", message: "nothing_to_push" },
        });
      }
      const title =
        (body.title ?? "Look 分层稿").trim().slice(0, 50) || "Look 分层稿";
      const result = await options.canva.pushPsd(user.id, {
        bytes: psd.buffer,
        title,
      });
      reply.header("x-psd-bytes", String(psd.buffer.length));
      return {
        designId: result.designId,
        url: result.url,
        layers: psd.textLayers + psd.imageLayers + psd.shapeLayers,
      };
    } catch (error) {
      reply.code(canvaFailureStatus(error));
      return { error: canvaFailureBody(error) };
    }
  });
}
