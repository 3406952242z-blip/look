// @credits-system — Direct generation routes with credit deduction and tier checks
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  type ImageQualityLevel,
  type Json,
  type VideoResolution,
  applicationErrorResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";
import type { CustomEndpointConfig } from "../generation/custom-endpoint.js";
import { generateWithCustomEndpoint } from "../generation/custom-image.js";

import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { CreditService } from "../features/credits/credit-service.js";
import { CreditServiceError } from "../features/credits/credit-service.js";
import type { TierGuard } from "../features/credits/tier-guard.js";
import { TierGuardError } from "../features/credits/tier-guard.js";
import type { JobService } from "../features/jobs/job-service.js";
import { JobServiceError } from "../features/jobs/job-service.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import { generateImage } from "../generation/image-generation.js";
import {
  firstAvailableImageModelId,
  getDefaultImageModelId,
  resolveImageProviderName,
} from "../generation/providers/registry.js";
import { createUserSupabaseClientFactory } from "../supabase/user.js";
import type {
  AuthenticatedUser,
  RequestAuthenticator,
} from "../supabase/user.js";

const generateImageRequestSchema = z.object({
  prompt: z.string().min(1),
  model: z.string().optional(),
  aspectRatio: z.enum(["1:1", "16:9", "9:16", "4:3", "3:4"]).optional(),
  quality: z.enum(["standard", "hd", "ultra"]).optional(),
  /** Reference images (URLs) for image-to-image edits like layer splitting. */
  inputImages: z.array(z.string()).max(3).optional(),
});

const generateVideoRequestSchema = z.object({
  prompt: z.string().min(1),
  model: z.string().optional(),
  duration: z.number().int().min(3).max(16).optional(),
  resolution: z.enum(["720p", "1080p", "4k"]).optional(),
  aspectRatio: z.enum(["16:9", "9:16"]).optional(),
  inputImages: z.array(z.string()).max(3).optional(),
});

export async function registerGenerateRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    creditService?: CreditService;
    jobService?: JobService;
    tierGuard?: TierGuard;
    uploadService: UploadService;
    viewerService: ViewerService;
  },
) {
  // BYO API: per-user image provider override (own endpoint + key)
  const createUserClient = createUserSupabaseClientFactory(loadServerEnv());

  /** 视频渠道同理：命中 kind='video' 的渠道就把配置塞进 job payload。 */
  async function fetchVideoOverride(
    user: { id: string; accessToken: string },
    model: string,
  ): Promise<CustomEndpointConfig | null> {
    try {
      const client = createUserClient(user.accessToken);
      const { data: endpoints } = await client
        .from("user_api_endpoints")
        .select(
          "base_url, api_key, models, auth_style, auth_header, protocol, extra_headers, extra_body",
        )
        .eq("user_id", user.id)
        .eq("kind", "video");
      const hit = (endpoints ?? []).find(
        (row) =>
          Array.isArray(row.models) &&
          (row.models as string[]).includes(model) &&
          Boolean(row.api_key),
      );
      if (!hit?.base_url) return null;
      return {
        baseUrl: hit.base_url as string,
        apiKey: hit.api_key as string,
        authStyle: ((hit.auth_style as string) ??
          "bearer") as CustomEndpointConfig["authStyle"],
        authHeader: (hit.auth_header as string) ?? "Authorization",
        protocol: ((hit.protocol as string) ??
          "openai") as CustomEndpointConfig["protocol"],
        extraHeaders: (hit.extra_headers as Record<string, string>) ?? {},
        extraBody: (hit.extra_body as Record<string, unknown>) ?? {},
      };
    } catch (err) {
      // 查不到就当没配，走官方 provider；不要因为渠道表读失败而阻断生成
      console.warn("[generate] video endpoint lookup failed:", err);
      return null;
    }
  }
  async function fetchImageOverride(
    user: { id: string; accessToken: string },
    model?: string,
  ) {
    try {
      const client = createUserClient(user.accessToken);

      // 多渠道：模型名命中哪个渠道，就用哪个渠道的 base + key。
      // 这样「flux 走 A 站、gpt-image 走 B 站」能同时成立，而不是只能二选一。
      if (model) {
        const { data: endpoints } = await client
          .from("user_api_endpoints")
          .select(
            "label, base_url, api_key, models, kind, auth_style, auth_header, protocol, extra_headers, extra_body",
          )
          .eq("user_id", user.id)
          // 图片只认 image 渠道。图、视渠道的模型名会撞（都叫 seedance 之类），
          // 不过滤就会把视频渠道拿去生成图。
          .eq("kind", "image");
        const hit = (endpoints ?? []).find(
          (row) =>
            Array.isArray(row.models) &&
            (row.models as string[]).includes(model) &&
            Boolean(row.api_key),
        );
        if (hit) {
          const protocol = (hit.protocol as string) ?? "openai";
          const authStyle = (hit.auth_style as string) ?? "bearer";
          // 标准 OpenAI 兼容 + Bearer：沿用原来的轻路径，不绕自定义执行器
          if (protocol === "openai" && authStyle === "bearer") {
            return {
              apiKey: hit.api_key as string,
              ...(hit.base_url ? { baseURL: hit.base_url as string } : {}),
            };
          }
          // 其余组合交给自定义执行器（Replicate / Higgsfield / 自定义 header…）
          return {
            apiKey: hit.api_key as string,
            ...(hit.base_url ? { baseURL: hit.base_url as string } : {}),
            custom: {
              baseUrl: hit.base_url as string,
              apiKey: hit.api_key as string,
              authStyle: authStyle as CustomEndpointConfig["authStyle"],
              authHeader: (hit.auth_header as string) ?? "Authorization",
              protocol: protocol as CustomEndpointConfig["protocol"],
              extraHeaders:
                (hit.extra_headers as Record<string, string>) ?? {},
              extraBody:
                (hit.extra_body as Record<string, unknown>) ?? {},
            } satisfies CustomEndpointConfig,
          };
        }
      }

      const { data } = await client
        .from("user_api_configs")
        .select("image_base_url, image_api_key")
        .eq("user_id", user.id)
        .maybeSingle();
      if (data?.image_api_key) {
        return {
          apiKey: data.image_api_key as string,
          ...(data.image_base_url
            ? { baseURL: data.image_base_url as string }
            : {}),
        };
      }
    } catch (err) {
      console.warn("[generate] user api config lookup failed:", err);
    }
    return undefined;
  }

  // ---- BYO API config: users manage their own provider credentials ----
  const userApiConfigSchema = z.object({
    imageBaseUrl: z.string().url().optional().or(z.literal("")),
    imageApiKey: z.string().optional(),
    imageModel: z.string().optional(),
    agentBaseUrl: z.string().url().optional().or(z.literal("")),
    agentApiKey: z.string().optional(),
    agentModel: z.string().optional(),
  });

  app.get("/api/user-api-config", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: {
          code: "unauthorized",
          message: "Missing or invalid bearer token.",
        },
      });
    }
    const client = createUserClient(user.accessToken);
    const { data } = await client
      .from("user_api_configs")
      .select("image_base_url, image_model, agent_base_url, agent_model")
      .eq("user_id", user.id)
      .maybeSingle();
    // never echo keys back — only whether one is set
    const hasKey = await client
      .from("user_api_configs")
      .select("image_api_key", { count: "exact", head: true })
      .eq("user_id", user.id)
      .not("image_api_key", "is", null);
    return reply.code(200).send({
      imageBaseUrl: data?.image_base_url ?? "",
      imageModel: data?.image_model ?? "",
      imageConfigured: (hasKey.count ?? 0) > 0,
      agentBaseUrl: data?.agent_base_url ?? "",
      agentModel: data?.agent_model ?? "",
    });
  });

  app.put("/api/user-api-config", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: {
          code: "unauthorized",
          message: "Missing or invalid bearer token.",
        },
      });
    }
    const parsed = userApiConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: "Invalid config payload.",
        },
      });
    }
    const body = parsed.data;
    const client = createUserClient(user.accessToken);
    const row: Record<string, unknown> = {
      user_id: user.id,
      image_base_url: body.imageBaseUrl || null,
      image_model: body.imageModel || null,
      agent_base_url: body.agentBaseUrl || null,
      agent_model: body.agentModel || null,
      updated_at: new Date().toISOString(),
    };
    // keys: empty string means "keep existing"; "clear" sentinel wipes it
    if (body.imageApiKey === "clear") row.image_api_key = null;
    else if (body.imageApiKey) row.image_api_key = body.imageApiKey;
    if (body.agentApiKey === "clear") row.agent_api_key = null;
    else if (body.agentApiKey) row.agent_api_key = body.agentApiKey;

    const { error } = await client
      .from("user_api_configs")
      .upsert(row as never);
    if (error) {
      console.error("[user-api-config] upsert failed:", error.message);
      return reply.code(500).send({
        error: {
          code: "config_save_failed",
          message: "Unable to save API config.",
        },
      });
    }
    return reply.code(200).send({ ok: true });
  });

  /**
   * 测试连接：把「这个 key 到底还能不能用」变成一次点击。
   *
   * base_url + key 是一对 —— 第三方网关的 key 打官方端点必然 401，而用户很难自己
   * 分辨是 key 错了、地址错了、还是对面挂了。这里直接拿配置好的 base 打一次
   * /models，把状态码和一句话判断回给界面。
   */
  const testConnectionSchema = z.object({
    kind: z.enum(["image", "agent"]).optional(),
    baseUrl: z.string().optional(),
    apiKey: z.string().optional(),
  });

  /**
   * 打一次 OpenAI 兼容的 /models，判断「这个 base + key 到底通不通」。
   * 只发 GET，不产生生成费用；/models 不支持的第三方网关会给 4xx，按「地址不支持探测」区分开，
   * 免得把能用的 key 说成坏的。
   */
  async function probeCompatibleEndpoint(
    baseUrl: string,
    apiKey: string,
  ): Promise<{
    ok: boolean;
    reason: string;
    message: string;
    status?: number;
    modelCount?: number | null;
  }> {
    const url = `${baseUrl.replace(/\/+$/, "")}/models`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
        signal: controller.signal,
      });
      if (response.ok) {
        let modelCount: number | null = null;
        try {
          const body = (await response.json()) as { data?: unknown[] };
          if (Array.isArray(body?.data)) modelCount = body.data.length;
        } catch {
          // 有的第三方网关 /models 不返回 JSON，HTTP 200 就够了
        }
        return {
          ok: true,
          reason: "ok",
          message:
            modelCount === null
              ? "通了（HTTP 200）"
              : `通了，这个地址上有 ${modelCount} 个模型`,
          modelCount,
        };
      }
      const keyRejected = response.status === 401 || response.status === 403;
      return {
        ok: false,
        reason: keyRejected ? "invalid_key" : "http_error",
        status: response.status,
        message: keyRejected
          ? `key 被拒（HTTP ${response.status}）—— 大概率是 key 和这个地址不匹配`
          : `对面返回 HTTP ${response.status}（这个地址可能不支持 /models 探测）`,
      };
    } catch (error) {
      const aborted = (error as Error)?.name === "AbortError";
      return {
        ok: false,
        reason: "unreachable",
        message: aborted ? "12 秒没响应，地址或网络不通" : "连不上这个地址",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  app.post("/api/user-api-config/test", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Missing or invalid bearer token." },
      });
    }
    const parsed = testConnectionSchema.safeParse(request.body ?? {});
    const kind = parsed.success ? (parsed.data.kind ?? "image") : "image";

    // 优先用请求里现填的（还没保存也能先试），否则读库里已保存的那份
    let baseUrl = (parsed.success ? parsed.data.baseUrl?.trim() : "") || "";
    let apiKey = (parsed.success ? parsed.data.apiKey?.trim() : "") || "";
    if (!baseUrl || !apiKey) {
      try {
        const client = createUserClient(user.accessToken);
        const { data } = await client
          .from("user_api_configs")
          .select("image_base_url, image_api_key, agent_base_url, agent_api_key")
          .eq("user_id", user.id)
          .maybeSingle();
        if (data) {
          baseUrl =
            baseUrl ||
            ((kind === "image" ? data.image_base_url : data.agent_base_url) ?? "");
          apiKey =
            apiKey ||
            ((kind === "image" ? data.image_api_key : data.agent_api_key) ?? "");
        }
      } catch (error) {
        console.warn("[user-api-config] test lookup failed:", error);
      }
    }

    if (!apiKey) {
      return reply.code(200).send({
        ok: false,
        reason: "no_key",
        message: "还没填 key（现在用的是平台默认，上面「模型接口体检」测的就是它）",
      });
    }
    if (!baseUrl) {
      return reply.code(200).send({
        ok: false,
        reason: "no_base_url",
        message: "还没填接口地址（例如 https://api.openai.com/v1）",
      });
    }
    return reply.code(200).send(await probeCompatibleEndpoint(baseUrl, apiKey));
  });

  // ---- 多渠道自带 API：一个用户可存多家服务商，按模型名路由 ----
  const endpointSchema = z.object({
    label: z.string().trim().min(1).max(60),
    baseUrl: z.string().trim().url(),
    apiKey: z.string().trim().min(1),
    models: z.array(z.string().trim().min(1)).max(200).default([]),
    // 渠道是给图用还是给视频用。图片渠道和视频渠道的模型名可能撞（都叫
    // seedance 之类），不分 kind 的话「哪家接哪个模型」会串。
    kind: z.enum(["image", "video"]).default("image"),
    // 鉴权方式：bearer=OpenAI 风格，token=Replicate，key-pair=Higgsfield
    // （`Key <id>:<secret>`），header=自定义头，query=放 URL 参数
    authStyle: z.enum(["bearer", "token", "key-pair", "header", "query"]).default("bearer"),
    authHeader: z.string().trim().max(60).default("Authorization"),
    protocol: z.enum(["openai", "openai-chat", "replicate", "raw"]).default("openai"),
    extraHeaders: z.record(z.string(), z.string()).default({}),
    extraBody: z.record(z.string(), z.unknown()).default({}),
  });

  const maskKey = (key: string) =>
    key.length <= 10 ? "••••" : `${key.slice(0, 6)}…${key.slice(-4)}`;

  app.get("/api/user-api-endpoints", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Missing or invalid bearer token." },
      });
    }
    const client = createUserClient(user.accessToken);
    const { data, error } = await client
      .from("user_api_endpoints")
      .select(
        "id, label, base_url, api_key, models, kind, auth_style, auth_header, protocol, extra_headers, extra_body, created_at",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    if (error) {
      return reply.code(500).send({
        error: { code: "endpoints_unavailable", message: error.message },
      });
    }
    // key 只回掩码：前端只需要知道「配了哪一个」，不需要原文
    return reply.send({
      endpoints: (data ?? []).map((row) => ({
        id: row.id as string,
        label: row.label as string,
        baseUrl: row.base_url as string,
        keyMasked: maskKey(row.api_key as string),
        models: (row.models as string[]) ?? [],
        kind: (row.kind as string) ?? "image",
        authStyle: (row.auth_style as string) ?? "bearer",
        authHeader: (row.auth_header as string) ?? "Authorization",
        protocol: (row.protocol as string) ?? "openai",
        extraHeaders: (row.extra_headers as Record<string, string>) ?? {},
        extraBody: (row.extra_body as Record<string, unknown>) ?? {},
        createdAt: row.created_at as string,
      })),
    });
  });

  app.post("/api/user-api-endpoints", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Missing or invalid bearer token." },
      });
    }
    const parsed = endpointSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: "渠道信息不完整：需要名称、接口地址、key（模型名可选）",
        },
      });
    }
    const body = parsed.data;
    const client = createUserClient(user.accessToken);
    const { data, error } = await client
      .from("user_api_endpoints")
      .insert({
        user_id: user.id,
        label: body.label,
        base_url: body.baseUrl,
        api_key: body.apiKey,
        models: body.models,
        kind: body.kind,
        auth_style: body.authStyle,
        auth_header: body.authHeader,
        protocol: body.protocol,
        extra_headers: body.extraHeaders as Json,
        extra_body: body.extraBody as Json,
      })
      .select(
        "id, label, base_url, api_key, models, kind, auth_style, auth_header, protocol, extra_headers, extra_body, created_at",
      )
      .maybeSingle();
    if (error) {
      return reply.code(500).send({
        error: { code: "endpoint_create_failed", message: error.message },
      });
    }
    return reply.code(201).send({
      endpoint: data
        ? {
            id: data.id as string,
            label: data.label as string,
            baseUrl: data.base_url as string,
            keyMasked: maskKey(data.api_key as string),
            models: (data.models as string[]) ?? [],
            kind: (data.kind as string) ?? "image",
            authStyle: (data.auth_style as string) ?? "bearer",
            authHeader: (data.auth_header as string) ?? "Authorization",
            protocol: (data.protocol as string) ?? "openai",
            extraHeaders: (data.extra_headers as Record<string, string>) ?? {},
            extraBody: (data.extra_body as Record<string, unknown>) ?? {},
            createdAt: data.created_at as string,
          }
        : null,
    });
  });

  app.delete("/api/user-api-endpoints/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Missing or invalid bearer token." },
      });
    }
    const id = (request.params as { id?: string })?.id ?? "";
    const client = createUserClient(user.accessToken);
    const { error } = await client
      .from("user_api_endpoints")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (error) {
      return reply.code(500).send({
        error: { code: "endpoint_delete_failed", message: error.message },
      });
    }
    return reply.code(204).send();
  });

  app.post("/api/user-api-endpoints/test", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Missing or invalid bearer token." },
      });
    }
    const body = (request.body ?? {}) as { baseUrl?: string; apiKey?: string; id?: string };
    let baseUrl = body.baseUrl?.trim() ?? "";
    let apiKey = body.apiKey?.trim() ?? "";
    if ((!baseUrl || !apiKey) && body.id) {
      const client = createUserClient(user.accessToken);
      const { data } = await client
        .from("user_api_endpoints")
        .select("base_url, api_key")
        .eq("id", body.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (data) {
        baseUrl = baseUrl || (data.base_url as string);
        apiKey = apiKey || (data.api_key as string);
      }
    }
    if (!baseUrl || !apiKey) {
      return reply.code(200).send({
        ok: false,
        reason: "no_key",
        message: "填好接口地址和 key 才能测（保存过的渠道可以直接测）",
      });
    }
    return reply.code(200).send(await probeCompatibleEndpoint(baseUrl, apiKey));
  });

  app.post("/api/agent/generate-image", async (request, reply) => {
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

    let payload: z.infer<typeof generateImageRequestSchema>;
    try {
      payload = generateImageRequestSchema.parse(request.body);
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

    // 顺序：请求指定 → 部署首选（IMAGE_DEFAULT_MODEL）→ 第一个已注册模型。
    // 只用 firstAvailable 会让配好的默认模型失效，落到任意 provider 的首项。
    const model =
      payload.model ??
      getDefaultImageModelId() ??
      firstAvailableImageModelId();
    if (!model) {
      return reply.code(400).send(
        applicationErrorResponseSchema.parse({
          error: {
            code: "provider_not_configured",
            message: "Image generation is not available.",
          },
        }),
      );
    }

    try {
      // ── Tier guard + credit checks ──
      const viewer = await options.viewerService.ensureViewer(user);
      let creditsCost = 0;

      // BYO API users skip the credit gate entirely: they burn their own key.
      const userOverride = await fetchImageOverride(user, model);
      if (options.creditService && options.tierGuard && !userOverride) {
        const sub = await options.creditService.getSubscription(
          viewer.workspace.id,
        );
        const quality: ImageQualityLevel = payload.quality ?? "hd";
        options.tierGuard.checkModelAccess(sub.plan, model);
        // Throws TierGuardError (resolution_not_allowed) if plan doesn't allow this quality
        options.tierGuard.checkResolution(sub.plan, quality);
        await options.tierGuard.checkConcurrency(viewer.workspace.id, sub.plan);
        creditsCost = options.tierGuard.calculateCreditCost(
          model,
          "image_generation",
          { quality },
        );

        // Deduct credits before generation
        if (creditsCost > 0) {
          await options.creditService.deductCredits(
            viewer.workspace.id,
            user.id,
            creditsCost,
            undefined,
            `Direct image generation: ${model}`,
          );
        }
      }

      // 自定义端点走自己的执行器。它不经过 registry ——那个注册表只认代码里
      // 写死的 9 家供应商，用户随手填的模型名在里面查不到，会直接被判
      // 「No provider registered」。所以命中自定义渠道时先在这里分出去。
      const GENERATE_TIMEOUT_MS = 180_000;
      const result =
        userOverride && "custom" in userOverride
          ? await Promise.race([
            generateWithCustomEndpoint(userOverride.custom, {
              prompt: payload.prompt,
              model,
              aspectRatio: payload.aspectRatio ?? "1:1",
              ...(payload.quality ? { quality: payload.quality } : {}),
              ...(payload.inputImages?.length
                ? { inputImages: payload.inputImages }
                : {}),
            }),
            new Promise<never>((_, reject) =>
              setTimeout(
                () =>
                  reject(
                    new Error(
                      `生成超时（${GENERATE_TIMEOUT_MS / 1000} 秒未返回），请重试`,
                    ),
                  ),
                GENERATE_TIMEOUT_MS,
              ),
            ),
          ])
        : await Promise.race([
            generateImage(
              resolveImageProviderName(model),
              {
                prompt: payload.prompt,
                model,
                aspectRatio: payload.aspectRatio ?? "1:1",
                ...(payload.quality ? { quality: payload.quality } : {}),
                ...(payload.inputImages?.length
                  ? { inputImages: payload.inputImages }
                  : {}),
              },
              userOverride,
            ),
            new Promise<never>((_, reject) =>
              setTimeout(
                () =>
                  reject(
                    new Error(
                      `生成超时（${GENERATE_TIMEOUT_MS / 1000} 秒未返回），请重试`,
                    ),
                  ),
                GENERATE_TIMEOUT_MS,
              ),
            ),
          ]);

      // Download and persist to Supabase Storage
      const { signedUrl, assetId } = await downloadAndUpload(
        result.url,
        result.mimeType,
        payload.prompt,
        user,
        options,
      );

      return reply.code(200).send({
        url: signedUrl,
        assetId,
        prompt: payload.prompt,
        mimeType: result.mimeType,
        width: result.width,
        height: result.height,
      });
    } catch (error) {
      // Handle tier/credit errors
      if (error instanceof TierGuardError) {
        return reply.code(error.statusCode).send(
          applicationErrorResponseSchema.parse({
            error: { code: error.code, message: error.message },
          }),
        );
      }
      if (error instanceof CreditServiceError) {
        return reply.code(error.statusCode).send(
          applicationErrorResponseSchema.parse({
            error: { code: error.code, message: error.message },
          }),
        );
      }

      const message =
        error instanceof Error ? error.message : "Image generation failed.";

      if (message.includes("No provider registered")) {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "provider_not_configured",
              message: "Image generation is not available.",
            },
          }),
        );
      }

      return reply.code(502).send(
        applicationErrorResponseSchema.parse({
          error: {
            code: "generation_failed",
            message,
          },
        }),
      );
    }
  });

  // ── POST /api/agent/generate-video ──────────────────────────
  app.post("/api/agent/generate-video", async (request, reply) => {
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

    let payload: z.infer<typeof generateVideoRequestSchema>;
    try {
      payload = generateVideoRequestSchema.parse(request.body);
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

    if (!options.jobService) {
      return reply.code(503).send(
        applicationErrorResponseSchema.parse({
          error: {
            code: "service_unavailable",
            message:
              "Video generation is not available (job service not configured).",
          },
        }),
      );
    }

    const model = payload.model ?? "google-official/veo-3.1-generate-preview";
    // 视频也能走用户自己的渠道。命中就把配置塞进 job payload —— worker 在
    // 另一个进程/时机执行，拿不到请求里的 user token，所以必须提前查好。
    const videoOverride = await fetchVideoOverride(user, model);

    try {
      // ── Tier guard + credit checks ──
      const viewer = await options.viewerService.ensureViewer(user);
      const workspaceId = viewer.workspace.id;
      let creditsCost = 0;

      // BYO API：用户烧自己的 key，不占我方额度，也就不适合再卡套餐白名单
      // （自定义模型本来就不在任何 plan 的名单里，卡了必然报 not_allowed）
      if (options.creditService && options.tierGuard && !videoOverride) {
        const sub = await options.creditService.getSubscription(workspaceId);
        options.tierGuard.checkModelAccess(sub.plan, model);
        if (payload.resolution) {
          options.tierGuard.checkVideoResolution(
            sub.plan,
            payload.resolution as VideoResolution,
          );
        }
        await options.tierGuard.checkConcurrency(workspaceId, sub.plan);
        creditsCost = options.tierGuard.calculateCreditCost(
          model,
          "video_generation",
          {
            ...(payload.duration != null ? { duration: payload.duration } : {}),
            ...(payload.resolution
              ? { resolution: payload.resolution as VideoResolution }
              : {}),
          },
        );
      }

      // ── Create job ──
      const job = await options.jobService.createJob(user, {
        workspaceId,
        jobType: "video_generation",
        payload: {
          prompt: payload.prompt,
          model,
          ...(videoOverride ? { custom_endpoint: videoOverride } : {}),
          ...(payload.duration != null ? { duration: payload.duration } : {}),
          ...(payload.resolution ? { resolution: payload.resolution } : {}),
          ...(payload.aspectRatio ? { aspect_ratio: payload.aspectRatio } : {}),
          ...(payload.inputImages?.length
            ? { input_images: payload.inputImages }
            : {}),
        },
      });

      // ── Deduct credits BEFORE generation ──
      if (options.creditService && creditsCost > 0) {
        try {
          const txId = await options.creditService.deductCredits(
            workspaceId,
            user.id,
            creditsCost,
            job.id,
            `Direct video generation: ${model}`,
          );
          await options.jobService.setCreditsInfo(job.id, creditsCost, txId);
        } catch (deductError) {
          await options.jobService.cancelJob(user, job.id).catch(() => {});
          throw deductError;
        }
      }

      // ── Poll until terminal state ──
      const POLL_INTERVAL = 3_000;
      const MAX_WAIT = 300_000; // 5 minutes

      const result = await pollJobUntilDone(
        options.jobService,
        job.id,
        POLL_INTERVAL,
        MAX_WAIT,
      );

      if ("error" in result) {
        return reply.code(502).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "generation_failed",
              message: result.error,
            },
          }),
        );
      }

      return reply.code(200).send({
        url: result.signed_url,
        assetId: result.asset_id,
        prompt: payload.prompt,
        mimeType: result.mime_type,
        width: result.width,
        height: result.height,
        durationSeconds: result.duration_seconds,
      });
    } catch (error) {
      if (error instanceof TierGuardError) {
        return reply.code(error.statusCode).send(
          applicationErrorResponseSchema.parse({
            error: { code: error.code, message: error.message },
          }),
        );
      }
      if (error instanceof CreditServiceError) {
        return reply.code(error.statusCode).send(
          applicationErrorResponseSchema.parse({
            error: { code: error.code, message: error.message },
          }),
        );
      }
      if (error instanceof JobServiceError) {
        return reply.code(error.statusCode).send(
          applicationErrorResponseSchema.parse({
            error: { code: error.code, message: error.message },
          }),
        );
      }

      const message =
        error instanceof Error ? error.message : "Video generation failed.";

      return reply.code(502).send(
        applicationErrorResponseSchema.parse({
          error: {
            code: "generation_failed",
            message,
          },
        }),
      );
    }
  });

  // ── Circle-select inpaint / outpaint (P0: 局部重绘 / 扩图) ──────
  // Client sends the source image (data URL) plus an RGBA mask where
  // TRANSPARENT pixels mark the area to regenerate. For outpainting the
  // client pads the image and masks the new border area. The result is
  // uploaded to storage and returned; the client places it on the canvas.
  const editImageRequestSchema = z.object({
    prompt: z.string().min(1),
    image: z.string().startsWith("data:"),
    mask: z.string().startsWith("data:").optional(),
    model: z.string().optional(),
    quality: z.enum(["standard", "hd", "ultra"]).optional(),
  });

  app.post(
    "/api/agent/edit-image",
    { bodyLimit: 30 * 1024 * 1024 }, // source + mask arrive as base64 data URLs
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

      let payload: z.infer<typeof editImageRequestSchema>;
      try {
        payload = editImageRequestSchema.parse(request.body);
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

      const model = payload.model ?? "openai-official/gpt-image-2";
      try {
        // ── Tier guard + credit checks (same as generate route) ──
        const viewer = await options.viewerService.ensureViewer(user);
        let creditsCost = 0;
        const editOverride = await fetchImageOverride(user);
        if (options.creditService && options.tierGuard && !editOverride) {
          const sub = await options.creditService.getSubscription(
            viewer.workspace.id,
          );
          const quality: ImageQualityLevel = payload.quality ?? "hd";
          options.tierGuard.checkModelAccess(sub.plan, model);
          options.tierGuard.checkResolution(sub.plan, quality);
          await options.tierGuard.checkConcurrency(
            viewer.workspace.id,
            sub.plan,
          );
          creditsCost = options.tierGuard.calculateCreditCost(
            model,
            "image_generation",
            { quality },
          );
          if (creditsCost > 0) {
            await options.creditService.deductCredits(
              viewer.workspace.id,
              user.id,
              creditsCost,
              undefined,
              `Image edit: ${model}`,
            );
          }
        }
        const result = await generateImage(
          resolveImageProviderName(model),
          {
            prompt: payload.prompt,
            model,
            aspectRatio: "1:1",
            inputImages: [payload.image],
            ...(payload.mask ? { mask: payload.mask } : {}),
            ...(payload.quality ? { quality: payload.quality } : {}),
          },
          editOverride,
        );

        const { signedUrl, assetId } = await downloadAndUpload(
          result.url,
          result.mimeType,
          payload.prompt,
          user,
          options,
        );

        return reply.code(200).send({
          url: signedUrl,
          assetId,
          prompt: payload.prompt,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
        });
      } catch (error) {
        if (error instanceof TierGuardError) {
          return reply.code(error.statusCode).send(
            applicationErrorResponseSchema.parse({
              error: { code: error.code, message: error.message },
            }),
          );
        }
        if (error instanceof CreditServiceError) {
          return reply.code(error.statusCode).send(
            applicationErrorResponseSchema.parse({
              error: { code: error.code, message: error.message },
            }),
          );
        }
        const message =
          error instanceof Error ? error.message : "Image edit failed.";
        if (message.includes("No provider registered")) {
          return reply.code(400).send(
            applicationErrorResponseSchema.parse({
              error: {
                code: "provider_not_configured",
                message: "Image editing is not available.",
              },
            }),
          );
        }
        return reply.code(502).send(
          applicationErrorResponseSchema.parse({
            error: { code: "generation_failed", message },
          }),
        );
      }
    },
  );
}

// ── Job polling helper ──────────────────────────────────────

type VideoJobResult = {
  signed_url: string;
  asset_id: string;
  width: number;
  height: number;
  duration_seconds: number;
  mime_type: string;
};

type PollResult = VideoJobResult | { error: string };

async function pollJobUntilDone(
  jobService: JobService,
  jobId: string,
  pollInterval: number,
  maxWait: number,
): Promise<PollResult> {
  const start = Date.now();

  while (Date.now() - start < maxWait) {
    await delay(pollInterval);

    const current = await jobService.getJobAdmin(jobId);

    if (current.status === "succeeded" && current.result) {
      const r = current.result as Record<string, unknown>;
      return {
        signed_url: (r.signed_url as string) ?? "",
        asset_id: (r.asset_id as string) ?? "",
        width: (r.width as number) ?? 0,
        height: (r.height as number) ?? 0,
        duration_seconds: (r.duration_seconds as number) ?? 0,
        mime_type: (r.mime_type as string) ?? "video/mp4",
      };
    }

    if (current.status === "dead_letter" || current.status === "canceled") {
      return { error: current.error_message ?? `Job ${current.status}` };
    }

    if (
      current.status === "failed" &&
      current.attempt_count >= current.max_attempts
    ) {
      return {
        error: current.error_message ?? "Job failed after max retries",
      };
    }
  }

  return { error: `Job timed out after ${maxWait / 1000}s` };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Image download + upload helper ──────────────────────────

async function downloadAndUpload(
  sourceUrl: string,
  mimeType: string,
  prompt: string,
  user: AuthenticatedUser,
  deps: { uploadService: UploadService; viewerService: ViewerService },
): Promise<{ signedUrl: string; assetId: string }> {
  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to download generated image: ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());

  const ext = mimeType === "image/webp" ? "webp" : "png";
  const slug = prompt
    .slice(0, 40)
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const fileName = `gen-${slug}-${Date.now()}.${ext}`;

  const viewer = await deps.viewerService.ensureViewer(user);

  const result = await deps.uploadService.uploadFile(user, {
    bucket: "project-assets",
    fileName,
    fileBuffer: buffer,
    mimeType,
    workspaceId: viewer.workspace.id,
  });

  return { signedUrl: result.url, assetId: result.asset.id };
}
