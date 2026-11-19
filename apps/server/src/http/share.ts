import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  ShareError,
  type ShareService,
} from "../features/share/share-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

const commentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  authorName: z.string().trim().max(40).optional(),
  elementId: z.string().max(120).nullish(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
});

const briefSchema = z.object({
  requiredText: z.array(z.string()).max(12).optional(),
  brandColors: z.array(z.string()).max(8).optional(),
  forbiddenText: z.array(z.string()).max(12).optional(),
  targetSize: z.string().max(40).optional(),
});

export async function registerShareRoutes(
  app: FastifyInstance,
  options: { auth: RequestAuthenticator; shares: ShareService },
): Promise<void> {
  const fail = (
    error: unknown,
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
  ) => {
    if (error instanceof ShareError) {
      return reply
        .code(error.statusCode)
        .send({ error: { code: error.code, message: error.message } });
    }
    const message = error instanceof Error ? error.message : "unknown error";
    return reply.code(500).send({ error: { code: "share_error", message } });
  };

  app.post("/api/canvases/:id/share", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      return reply.code(200).send(await options.shares.create(user, id));
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.delete("/api/canvases/:id/share", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      await options.shares.revoke(user, id);
      return reply.code(204).send();
    } catch (error) {
      return fail(error, reply);
    }
  });

  // Public: the token is the credential.
  app.get("/api/share/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    try {
      return reply.code(200).send(await options.shares.readByToken(token));
    } catch (error) {
      return fail(error, reply);
    }
  });

  /**
   * 分享页取图：一张一个请求。
   *
   * 以前所有图片都以 base64 挤在 JSON 里，1.76MB 得等它一次下完才出第一张；
   * 拆开之后浏览器并行取，且 id 不变 → immutable，回头再看直接命中缓存。
   */
  app.get<{ Params: { token: string; fileId: string } }>(
    "/api/share/:token/file/:fileId",
    async (request, reply) => {
      const { token, fileId } = request.params;
      try {
        const file = await options.shares.readFileByToken(token, fileId);
        if ("redirect" in file) {
          // 已经外置到 Storage：让浏览器直连，别让这台机器再当一次中转
          return reply
            .code(302)
            .header("location", file.redirect)
            .header("cache-control", "public, max-age=604800")
            .send();
        }
        return reply
          .code(200)
          .header("content-type", file.mimeType)
          .header("cache-control", "public, max-age=604800, immutable")
          .header("etag", `"${fileId}"`)
          .send(file.bytes);
      } catch (error) {
        return fail(error, reply);
      }
    },
  );

  app.post("/api/share/:token/comments", async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = commentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "请求无效。",
        },
      });
    }
    try {
      const comment = await options.shares.commentByToken(token, {
        body: parsed.data.body,
        ...(parsed.data.authorName
          ? { authorName: parsed.data.authorName }
          : {}),
        elementId: parsed.data.elementId ?? null,
        ...(parsed.data.x != null ? { x: parsed.data.x } : {}),
        ...(parsed.data.y != null ? { y: parsed.data.y } : {}),
      });
      return reply.code(201).send({ comment });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.get("/api/canvases/:id/comments", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      return reply
        .code(200)
        .send({ comments: await options.shares.listComments(user, id) });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.post("/api/canvases/:id/comments", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    const payload = (request.body ?? {}) as {
      body?: unknown;
      x?: unknown;
      y?: unknown;
      elementId?: unknown;
    };
    if (typeof payload.body !== "string") {
      return reply.code(400).send({
        error: { code: "invalid_body", message: "body 必须是字符串。" },
      });
    }
    try {
      const comment = await options.shares.createOwnerComment(user, id, {
        body: payload.body,
        x: typeof payload.x === "number" ? payload.x : null,
        y: typeof payload.y === "number" ? payload.y : null,
        elementId:
          typeof payload.elementId === "string" ? payload.elementId : null,
      });
      return reply.code(201).send(comment);
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.post(
    "/api/canvases/:id/comments/:commentId/resolve",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user)
        return reply
          .code(401)
          .send({ error: { code: "unauthorized", message: "Missing token." } });
      const { id, commentId } = request.params as {
        id: string;
        commentId: string;
      };
      try {
        await options.shares.resolveComment(user, id, commentId);
        return reply.code(204).send();
      } catch (error) {
        return fail(error, reply);
      }
    },
  );

  app.put("/api/canvases/:id/brief", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    // 兼容客户端把载荷多包一层 { brief: {...} } 的写法：这是最容易犯的形状错误，
    // 与其静默清空，不如认下来。
    const rawBody = request.body as Record<string, unknown> | undefined;
    const candidate =
      rawBody && typeof rawBody === "object" && "brief" in rawBody
        ? rawBody.brief
        : rawBody;
    const parsed = briefSchema.safeParse(candidate ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "请求无效。",
        },
      });
    }
    if (Object.keys(parsed.data).length === 0) {
      return reply.code(400).send({
        error: {
          code: "empty_brief",
          message: "brief 里没有任何已知字段，拒绝用空对象覆盖已有内容。",
        },
      });
    }
    try {
      return reply.code(200).send({
        brief: await options.shares.updateBrief(user, id, parsed.data),
      });
    } catch (error) {
      return fail(error, reply);
    }
  });

  // ── 版本快照 ────────────────────────────────────────────────────────────
  // 设计师把「这一刻的画布」发布成一个版本，甲方在分享链接里可以回看历史版本。
  // 不登录也能读版本列表与单个版本内容 —— 甲方手上只有链接。

  const versionLabelSchema = z.object({
    label: z.string().trim().max(120).optional(),
  });

  app.post("/api/canvases/:id/versions", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    const parsed = versionLabelSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "请求无效。",
        },
      });
    }
    try {
      return reply.code(201).send({
        version: await options.shares.publishVersion(
          user,
          id,
          parsed.data.label ?? "",
        ),
      });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.get("/api/canvases/:id/versions", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user)
      return reply
        .code(401)
        .send({ error: { code: "unauthorized", message: "Missing token." } });
    const { id } = request.params as { id: string };
    try {
      return reply
        .code(200)
        .send({ versions: await options.shares.listVersions(user, id) });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.get("/api/share/:token/versions", async (request, reply) => {
    const { token } = request.params as { token: string };
    try {
      return reply
        .code(200)
        .send({ versions: await options.shares.listVersionsByToken(token) });
    } catch (error) {
      return fail(error, reply);
    }
  });

  app.get("/api/share/:token/versions/:versionId", async (request, reply) => {
    const { token, versionId } = request.params as {
      token: string;
      versionId: string;
    };
    try {
      return reply
        .code(200)
        .send(await options.shares.readVersionByToken(token, versionId));
    } catch (error) {
      return fail(error, reply);
    }
  });
}
