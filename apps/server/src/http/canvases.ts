import type { FastifyInstance, FastifyReply } from "fastify";
import { eraseTextRegions } from "../features/export/erase-text.js";
import {
  extractTextFromImage,
  ocrWarmStatus,
  warmOcr,
} from "../features/export/ocr-extract.js";
import {
  type CanvasFileRecord,
  type PsdElement,
  buildPsd,
} from "../features/export/psd-export.js";
import { hydrateCanvasFiles } from "../features/export/hydrate-files.js";
import { buildPptx } from "../features/export/pptx-export.js";
import { traceImage } from "../features/export/vector-trace.js";
import { createZip } from "../features/export/zip.js";

import {
  applicationErrorResponseSchema,
  canvasGetResponseSchema,
  canvasSaveRequestSchema,
  canvasSaveResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import {
  type CanvasService,
  CanvasServiceError,
} from "../features/canvas/canvas-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

export async function registerCanvasRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    canvasService: CanvasService;
  },
) {
  app.get<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const canvas = await options.canvasService.getCanvas(
          user,
          request.params.canvasId,
        );
        return reply.code(200).send(canvasGetResponseSchema.parse({ canvas }));
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );

  /**
   * 整套 PSD：画布上每个图片元素导成一个独立 PSD（尺寸等于该图本身），打包 zip。
   *
   * 为什么按元素拆而不是一个大 PSD：交付场景里客户要的是"这套里第三张"，不是"一张 40000px 宽、
   * 里面躺着十二个图层的巨图"。单张失败跳过，不拖垮整包。
   */
  app.post<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/export/psd-batch",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const canvas = await options.canvasService.getCanvas(
          user,
          request.params.canvasId,
        );
        const content = (canvas?.content ?? {}) as {
          elements?: PsdElement[];
          files?: CanvasFileRecord;
          appState?: { viewBackgroundColor?: string };
        };
        const query = request.query as { compress?: string };
        const compress = query.compress === "1" || query.compress === "true";
        // storage-first 画布的图片是签名 URL，buildPsd 只认 base64：先抓回内存，否则整批图都导不出
        const files = await hydrateCanvasFiles(content.files);

        const images = (content.elements ?? []).filter(
          (element) =>
            !element.isDeleted && element.type === "image" && element.fileId,
        );
        const entries: { name: string; data: Buffer }[] = [];
        let skipped = 0;

        for (const [index, element] of images.entries()) {
          const single = await buildPsd({
            elements: [{ ...element, x: 0, y: 0 }],
            files,
            compress,
            ...(content.appState?.viewBackgroundColor
              ? { background: content.appState.viewBackgroundColor }
              : {}),
          });
          if (single.buffer.length === 0 || single.imageLayers === 0) {
            skipped += 1;
            continue;
          }
          const seq = String(index + 1).padStart(2, "0");
          entries.push({ name: `${seq}-image.psd`, data: single.buffer });
        }

        if (entries.length === 0) {
          return reply.code(422).send({
            error: "nothing_to_export",
            message: "画布上没有可导出的图片（生成中的占位图会被跳过）。",
          });
        }

        const zip = createZip(entries);
        reply
          .header("content-type", "application/zip")
          .header(
            "content-disposition",
            `attachment; filename="look-psd-${request.params.canvasId.slice(0, 8)}.zip"`,
          )
          .header("x-file-count", String(entries.length))
          .header("x-skipped-elements", String(skipped));
        return reply.send(zip);
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );

  /**
   * 分层 PSD 导出。
   *
   * 为什么在服务端做：图层信息（哪些是文字、哪些同属一次生成）只有画布数据结构知道，
   * 前端拿到的已经是渲染结果；在服务端导出才能保证文字是**可编辑文字层**而不是一张图。
   *
   * 服务端不栅格化矢量形状，也不假装能：矩形/箭头会被跳过并在响应头里报数，
   * 界面照实告诉用户有几个元素没进去。
   */
  app.post<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/export/pptx",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        // 与 PSD 同源：读服务端的画布内容，不信任客户端传来的元素快照
        const canvas = await options.canvasService.getCanvas(
          user,
          request.params.canvasId,
        );
        const content = (canvas?.content ?? {}) as {
          elements?: PsdElement[];
          files?: CanvasFileRecord;
          appState?: { viewBackgroundColor?: string };
        };
        const result = await buildPptx({
          elements: content.elements ?? [],
          files: await hydrateCanvasFiles(content.files),
          ...(content.appState?.viewBackgroundColor
            ? { background: content.appState.viewBackgroundColor }
            : {}),
          ...((canvas as { name?: string } | null)?.name
            ? { title: (canvas as { name?: string }).name as string }
            : {}),
        });
        return reply
          .header(
            "content-type",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          )
          .header(
            "content-disposition",
            `attachment; filename="look-${request.params.canvasId.slice(0, 8)}.pptx"`,
          )
          .header("x-slide-count", String(result.slides))
          .header("x-text-layers", String(result.texts))
          .header("x-image-layers", String(result.images))
          .header("x-shape-layers", String(result.shapes))
          .header("x-skipped", JSON.stringify(result.skipped))
          .send(result.buffer);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "pptx export failed";
        return reply
          .code(500)
          .send({ error: { code: "pptx_export_failed", message } });
      }
    },
  );

  app.post<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/export/psd",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const canvas = await options.canvasService.getCanvas(
          user,
          request.params.canvasId,
        );
        const content = (canvas?.content ?? {}) as {
          elements?: PsdElement[];
          files?: CanvasFileRecord;
          appState?: { viewBackgroundColor?: string };
        };
        const query = request.query as { compress?: string; element?: string };
        const compress = query.compress === "1" || query.compress === "true";
        const files = await hydrateCanvasFiles(content.files);
        const onlyElement =
          typeof query.element === "string" ? query.element : undefined;

        // 单张导出：把该元素移到原点，PSD 尺寸就等于这张图本身 —— 交付时不必再裁切
        const elements = onlyElement
          ? (content.elements ?? [])
              .filter((element) => element.id === onlyElement)
              .map((element) => ({ ...element, x: 0, y: 0 }))
          : (content.elements ?? []);

        const result = await buildPsd({
          elements,
          files,
          compress,
          ...(content.appState?.viewBackgroundColor
            ? { background: content.appState.viewBackgroundColor }
            : {}),
        });
        if (result.buffer.length === 0) {
          return reply.code(422).send({
            error: "nothing_to_export",
            message: "画布上没有可导出为 PSD 的内容（文字或图片）。",
          });
        }
        const skippedTotal = Object.values(result.skipped).reduce(
          (a, b) => a + b,
          0,
        );
        reply
          .header("content-type", "image/vnd.adobe.photoshop")
          .header(
            "content-disposition",
            `attachment; filename="look-${request.params.canvasId.slice(0, 8)}.psd"`,
          )
          .header(
            "x-layer-count",
            String(result.textLayers + result.imageLayers + result.shapeLayers),
          )
          .header("x-shape-layers", String(result.shapeLayers))
          .header("x-text-layers", String(result.textLayers))
          .header("x-text-rasters", String(result.textRasters))
          .header("x-image-layers", String(result.imageLayers))
          .header("x-skipped-elements", String(skippedTotal))
          .header("x-missing-images", String(result.missingImages));
        return reply.send(result.buffer);
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );

  // 版本号缓存：3 秒 TTL + 同键合并。
  //
  // 每次轮询都是一次跨洋往返（实测 0.5–2.2 秒），而一张画布 3 秒内改两次的概率极低；
  // 同一画布开两三个标签页时，合并把这几个并发查询压成一次。
  // 键带上 user.id：版本号是那条画布的可见性判断结果，不能跨用户复用。
  const VERSION_TTL_MS = 3000;
  const versionCache = new Map<string, { expiresAt: number; value: unknown }>();
  const versionInflight = new Map<string, Promise<unknown>>();

  /**
   * 轻量版本号：只回 updated_at。
   *
   * 为什么需要：agent 或 worker 改完画布，前端不会知道——canvas.sync 只在 run 流式期间
   * 发给发起它的那个标签页，流结束后才落库的图片（worker 兜底）谁都收不到通知，
   * 用户只能刷新才看到图，看起来就像"选了选项没出图"。这条接口让客户端低成本轮询。
   */
  app.get<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/version",
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const canvasId = request.params.canvasId;
        const key = `${user.id}:${canvasId}`;

        const hit = versionCache.get(key);
        if (hit && hit.expiresAt > Date.now())
          return reply.code(200).send(hit.value);

        let task = versionInflight.get(key);
        if (!task) {
          task = options.canvasService
            .getCanvasVersion(user, canvasId)
            .then((version) => {
              versionCache.set(key, {
                expiresAt: Date.now() + VERSION_TTL_MS,
                value: version,
              });
              return version;
            })
            .finally(() => {
              versionInflight.delete(key);
            });
          versionInflight.set(key, task);
        }
        return reply.code(200).send(await task);
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );

  app.put<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId",
    { bodyLimit: 50 * 1024 * 1024 }, // 50 MB — canvas content includes base64 image data
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const payload = canvasSaveRequestSchema.parse(request.body);
        const saveResult = await options.canvasService.saveCanvasContent(
          user,
          request.params.canvasId,
          payload.content,
          payload.baseRevision,
        );
        const bodySize = JSON.stringify(request.body).length;
        request.log.info(
          { canvasId: request.params.canvasId, bodyBytes: bodySize },
          "canvas.save OK",
        );
        // 存完立即失效：否则刚改完的这 3 秒里，轮询还在回旧的 updated_at
        versionCache.delete(`${user.id}:${request.params.canvasId}`);
        return reply.code(200).send(
          canvasSaveResponseSchema.parse({
            ok: true,
            merged: saveResult.merged,
            revision: saveResult.revision,
          }),
        );
      } catch (error) {
        request.log.error(
          { canvasId: request.params.canvasId, err: error },
          "canvas.save FAILED",
        );
        return sendCanvasError(error, reply);
      }
    },
  );
  /**
   * 描摹：把画布上的一张位图转成 SVG 路径。
   *
   * 只对 logo / 字标 / 图标有意义；照片转出来是色块马赛克，所以入口文案写「描摹」不写「矢量化」。
   */
  app.post<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/trace",
    async (request, reply) => {
      const canvasId = request.params.canvasId;
      const body = (request.body ?? {}) as {
        elementId?: string;
        maxColors?: number;
        binary?: boolean;
      };
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const canvas = await options.canvasService.getCanvas(user, canvasId);
      const content = (canvas?.content ?? {}) as {
        elements?: Record<string, unknown>[];
        files?: Record<string, { dataURL?: string; mimeType?: string }>;
      };
      const elements = (content.elements ?? []).filter((el) => !el.isDeleted);
      const target = body.elementId
        ? elements.find((el) => el.id === body.elementId)
        : elements.filter((el) => el.type === "image").at(-1);
      if (!target || target.type !== "image") {
        reply.code(404);
        return { error: "no_image_selected" };
      }
      // storage-first 画布的图外置在 Storage 里，这里必须先抓回 base64，
      // 否则每个「描摹 / 文字提取」都直接 404 missing_image_bytes，界面上只是没反应。
      const files = await hydrateCanvasFiles(content.files);
      const file = files[String(target.fileId ?? "")];
      if (!file?.dataURL?.startsWith("data:")) {
        reply.code(404);
        return { error: "missing_image_bytes" };
      }
      const comma = file.dataURL.indexOf(",");
      const bytes = Buffer.from(
        comma > 0 ? file.dataURL.slice(comma + 1) : "",
        "base64",
      );
      if (bytes.length === 0) {
        reply.code(404);
        return { error: "missing_image_bytes" };
      }
      try {
        const result = traceImage(bytes, file.mimeType, {
          maxColors: body.maxColors,
          binary: body.binary,
        });
        reply
          .header("x-trace-bytes", String(result.bytes))
          .header("x-trace-colors", String(result.colors))
          .header("x-trace-paths", String(result.paths))
          .header("content-type", "image/svg+xml; charset=utf-8");
        return reply.send(result.svg);
      } catch (error) {
        const message = error instanceof Error ? error.message : "trace_failed";
        reply.code(message === "unsupported_image" ? 415 : 500);
        return { error: message };
      }
    },
  );

  /**
   * 文字提取：把画布上的一张位图 OCR 成「行」，交给前端落成可编辑文字层。
   * 不写回画布——落不落、落在哪、用多大字号，是客户端的事。
   */
  app.post<{ Params: { canvasId: string } }>(
    "/api/canvases/:canvasId/ocr",
    async (request, reply) => {
      const canvasId = request.params.canvasId;
      const body = (request.body ?? {}) as {
        elementId?: string;
        lang?: string;
        /** 默认擦掉原图上的字，让底图和文字层是同一份内容；传 false 保留原样 */
        eraseText?: boolean;
      };
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const canvas = await options.canvasService.getCanvas(user, canvasId);
      const content = (canvas?.content ?? {}) as {
        elements?: Record<string, unknown>[];
        files?: Record<string, { dataURL?: string; mimeType?: string }>;
      };
      const elements = (content.elements ?? []).filter((el) => !el.isDeleted);
      const target = body.elementId
        ? elements.find((el) => el.id === body.elementId)
        : elements.filter((el) => el.type === "image").at(-1);
      if (!target || target.type !== "image") {
        reply.code(404);
        return { error: "no_image_selected" };
      }
      // storage-first 画布的图外置在 Storage 里，这里必须先抓回 base64，
      // 否则每个「描摹 / 文字提取」都直接 404 missing_image_bytes，界面上只是没反应。
      const files = await hydrateCanvasFiles(content.files);
      const file = files[String(target.fileId ?? "")];
      if (!file?.dataURL?.startsWith("data:")) {
        reply.code(404);
        return { error: "missing_image_bytes" };
      }
      const comma = file.dataURL.indexOf(",");
      const bytes = Buffer.from(
        comma > 0 ? file.dataURL.slice(comma + 1) : "",
        "base64",
      );
      if (bytes.length === 0) {
        reply.code(404);
        return { error: "missing_image_bytes" };
      }
      try {
        const result = await extractTextFromImage(bytes, { lang: body.lang });
        reply.header("x-ocr-lines", String(result.kept));
        // 擦字：只有识别到内容才有意义；失败不影响文字层，底图沿用原图
        if (body.eraseText !== false && result.lines.length > 0) {
          try {
            const erased = await eraseTextRegions(
              bytes,
              result.lines.map((line) => line.bbox),
            );
            reply.header("x-ocr-erase", erased.quality);
            return {
              ...result,
              cleanedImage: `data:image/png;base64,${erased.png.toString("base64")}`,
              eraseQuality: erased.quality,
              eraseSpread: erased.spread,
            };
          } catch (eraseError) {
            console.warn("[ocr] erase failed, keep original image", eraseError);
          }
        }
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : "ocr_failed";
        reply.code(500);
        return { error: message };
      }
    },
  );

  /**
   * 预热语言包：前端空闲时调一下，用户点「文字提取」就不用等下载。
   * GET 查状态，POST 触发（幂等，已经在建就复用在建的那个）。
   */
  app.get("/api/ocr/warmup", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);
    const lang = (request.query as { lang?: string } | undefined)?.lang;
    return { lang: lang ?? "chi_sim+eng", ready: ocrWarmStatus(lang) };
  });

  app.post("/api/ocr/warmup", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);
    const body = (request.body ?? {}) as { lang?: string };
    const result = await warmOcr(body.lang);
    return result;
  });
}

function sendUnauthorized(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

function sendCanvasError(error: unknown, reply: FastifyReply) {
  if (error instanceof CanvasServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: {
          code: error.code,
          message: error.message,
        },
      }),
    );
  }

  if (isZodError(error)) {
    return reply.code(400).send({
      issues: error.issues,
      message: "Invalid request body",
    });
  }

  return reply.code(500).send(
    applicationErrorResponseSchema.parse({
      error: {
        code: "application_error",
        message: "Internal server error.",
      },
    }),
  );
}

function isZodError(
  error: unknown,
): error is { issues: unknown[]; name: string } {
  return (
    error instanceof Error &&
    error.name === "ZodError" &&
    "issues" in error &&
    Array.isArray(error.issues)
  );
}
