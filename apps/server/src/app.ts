import compress from "@fastify/compress";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import type { BaseLanguageModel } from "@langchain/core/language_models/base";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";

import type { LoomicAgentFactory } from "./agent/deep-agent.js";
import {
  type AgentPersistenceService,
  createAgentPersistenceService,
} from "./agent/persistence/index.js";
import { createAgentRunService } from "./agent/runtime.js";
import {
  type ServerEnv,
  loadServerEnv,
  resolveDefaultAgentModel,
} from "./config/env.js";
import {
  type AgentRunMetadataService,
  createAgentRunMetadataService,
} from "./features/agent-runs/agent-run-service.js";
import { createAssetLibraryService } from "./features/assets/asset-library-service.js";
import {
  type ViewerService,
  createViewerService,
} from "./features/bootstrap/ensure-user-foundation.js";
import {
  type BrandKitService,
  createBrandKitService,
} from "./features/brand-kit/brand-kit-service.js";
import { createCanvaService } from "./features/canva/canva-service.js";
import {
  type CanvasService,
  createCanvasService,
} from "./features/canvas/canvas-service.js";
import {
  type ChatService,
  createChatService,
} from "./features/chat/chat-service.js";
import {
  type ThreadService,
  createThreadService,
} from "./features/chat/thread-service.js";
import { createCommissionService } from "./features/commissions/commission-service.js";
import {
  type CreditService,
  createCreditService,
} from "./features/credits/credit-service.js";
import {
  createUnlimitedCreditService,
  createUnlimitedTierGuard,
} from "./features/credits/self-use.js";
import {
  type TierGuard,
  createTierGuard,
} from "./features/credits/tier-guard.js";
import {
  type JobService,
  createJobService,
} from "./features/jobs/job-service.js";
import { createMemoryService } from "./features/memory/memory-service.js";
import { createLemonSqueezyClient } from "./features/payments/lemon-squeezy-client.js";
import {
  type PaymentService,
  buildVariantMap,
  createPaymentService,
} from "./features/payments/payment-service.js";
import {
  type ProjectService,
  createProjectService,
} from "./features/projects/project-service.js";
import { createResearchService } from "./features/research/research-service.js";
import {
  type SettingsService,
  createSettingsService,
} from "./features/settings/settings-service.js";
import { createShareService } from "./features/share/share-service.js";
import {
  type UploadService,
  createUploadService,
} from "./features/uploads/upload-service.js";
import { registerAllProviders } from "./generation/providers/register-all.js";
import { registerAssetRoutes } from "./http/assets.js";
import { registerInspirationRoutes } from "./http/inspiration.js";
import { registerProviderHealthRoutes } from "./http/provider-health.js";
import { registerAuthRoutes } from "./http/auth.js";
import { registerBrandKitRoutes } from "./http/brand-kits.js";
import { registerEventRoutes } from "./http/events.js";
import { registerCanvaRoutes } from "./http/canva.js";
import { registerCanvasRoutes } from "./http/canvases.js";
import { registerChatRoutes } from "./http/chat.js";
import { registerCommissionRoutes } from "./http/commissions.js";
import { registerCommunityRoutes } from "./http/community.js";
import { registerCreditRoutes } from "./http/credits.js";
import { registerDeckRoutes } from "./http/decks.js";
import { registerFontsRoutes } from "./http/fonts.js";
import { registerGenerateRoutes } from "./http/generate.js";
import { registerHealthRoutes } from "./http/health.js";
import { registerImageModelRoutes } from "./http/image-models.js";
import { registerImageProxyRoute } from "./http/image-proxy.js";
import { registerJobRoutes } from "./http/jobs.js";
import { registerMemoryRoutes } from "./http/memories.js";
import { registerModelRoutes } from "./http/models.js";
import { registerPaymentWebhookRoute } from "./http/payments-webhook.js";
import {
  registerPaymentRoutes,
  registerSelfUseSubscriptionRoute,
} from "./http/payments.js";
import { registerProjectRoutes } from "./http/projects.js";
import {
  GENERATION_RATE_LIMIT,
  createRateLimiter,
  isCostlyRoute,
  rateLimitKey,
} from "./http/rate-limit.js";
import { registerResearchRoutes } from "./http/research.js";
import { registerRunRoutes } from "./http/runs.js";
import { registerSettingsRoutes } from "./http/settings.js";
import { registerShareRoutes } from "./http/share.js";
import { registerSkillDistillRoute } from "./http/skills-distill.js";
import { registerMarketplaceRoutes } from "./http/skills-marketplace.js";
import { registerSkillRoutes } from "./http/skills.js";
import { registerStoryboardRoutes } from "./http/storyboard.js";
import { registerSubjectsRoutes } from "./http/subjects.js";
import { registerUploadRoutes } from "./http/uploads.js";
import { registerVideoModelRoutes } from "./http/video-models.js";
import { registerViewerRoutes } from "./http/viewer.js";
import { createPgmqClient } from "./queue/pgmq-client.js";
import { createAdminSupabaseClient } from "./supabase/admin.js";
import {
  type RequestAuthenticator,
  createSupabaseRequestAuthenticator,
  createUserSupabaseClientFactory,
} from "./supabase/user.js";
import { ConnectionManager } from "./ws/connection-manager.js";
import { CanvasEventBuffer } from "./ws/event-buffer.js";
import { registerWsRoute } from "./ws/handler.js";

export type BuildAppOptions = {
  agentFactory?: LoomicAgentFactory;
  agentModel?: BaseLanguageModel | string;
  agentPersistenceService?: AgentPersistenceService;
  agentRunMetadataService?: AgentRunMetadataService;
  auth?: RequestAuthenticator;
  brandKitService?: BrandKitService;
  canvasService?: CanvasService;
  chatService?: ChatService;
  connectionManager?: ConnectionManager;
  creditService?: CreditService;
  env?: Partial<ServerEnv>;
  jobService?: JobService;
  paymentService?: PaymentService;
  tierGuard?: TierGuard;
  uploadService?: UploadService;
  mockEventDelayMs?: number;
  projectService?: ProjectService;
  settingsService?: SettingsService;
  threadService?: ThreadService;
  viewerService?: ViewerService;
};

export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const env = loadServerEnv(options.env);

  // Register generation providers (shared with worker.ts)
  registerAllProviders(env);

  const app = Fastify({
    logger: { level: "info" },
  });
  // 分享 / 画布接口返回的是几百 KB 到 2 MB 的 JSON，不压缩就等着慢慢传。
  // 实测分享响应 1.82MB → gzip 只剩零头；阈值 1KB 是为了不给小响应加开销。
  await app.register(compress, {
    global: true,
    threshold: 1024,
    encodings: ["gzip", "deflate"],
  });
  void app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024 },
  });
  void app.register(async (instance) => {
    await instance.register(websocket);
    await registerWsRoute(instance, {
      agentRuns,
      agentRunMetadataService,
      auth,
      chatService,
      connectionManager,
      eventBuffer,
      settingsService,
      threadService,
      viewerService,
    });
  });
  const auth = options.auth ?? createSupabaseRequestAuthenticator(env);
  const createUserClient = createUserSupabaseClientFactory(env);
  let adminClient: ReturnType<typeof createAdminSupabaseClient> | undefined;
  const getAdminClient = () => {
    adminClient ??= createAdminSupabaseClient(env);
    return adminClient;
  };
  const viewerService =
    options.viewerService ?? createViewerService({ getAdminClient });
  const projectService =
    options.projectService ??
    createProjectService({ createUserClient, viewerService });
  const researchService = createResearchService({ createUserClient });
  const brandKitService =
    options.brandKitService ?? createBrandKitService({ createUserClient });
  const canvasService =
    options.canvasService ??
    createCanvasService({ createUserClient, adminClient: getAdminClient() });
  const threadService =
    options.threadService ?? createThreadService({ createUserClient });
  const chatService =
    options.chatService ??
    createChatService({ createUserClient, threadService });
  const agentRunMetadataService =
    options.agentRunMetadataService ??
    createAgentRunMetadataService({ getAdminClient });
  const agentPersistenceService =
    options.agentPersistenceService ?? createAgentPersistenceService(env);
  const settingsService =
    options.settingsService ??
    createSettingsService({
      createUserClient,
      defaultModel: resolveDefaultAgentModel(env),
    });
  const uploadService =
    options.uploadService ?? createUploadService({ createUserClient });
  const assetLibraryService = createAssetLibraryService({ createUserClient });
  const pgmq = env.supabaseDbUrl
    ? createPgmqClient(env.supabaseDbUrl)
    : undefined;
  const jobService =
    options.jobService ??
    (pgmq
      ? createJobService({ createUserClient, getAdminClient, pgmq })
      : undefined);
  const creditService =
    options.creditService ??
    (env.unlimitedCredits
      ? createUnlimitedCreditService()
      : createCreditService({ getAdminClient }));
  const tierGuard =
    options.tierGuard ??
    (env.unlimitedCredits
      ? createUnlimitedTierGuard()
      : createTierGuard({ getAdminClient }));

  // Payment service — only created when Lemon Squeezy is configured
  let paymentService: PaymentService | undefined = options.paymentService;
  if (!paymentService && env.lemonSqueezyApiKey && env.lemonSqueezyStoreId) {
    const lsClient = createLemonSqueezyClient({
      apiKey: env.lemonSqueezyApiKey,
      storeId: env.lemonSqueezyStoreId,
    });
    paymentService = createPaymentService({
      lemonSqueezy: lsClient,
      getAdminClient,
      variantMap: buildVariantMap(env),
      webOrigin: env.webOrigin,
    });
  }

  const connectionManager =
    options.connectionManager ?? new ConnectionManager();
  const eventBuffer = new CanvasEventBuffer();
  setInterval(() => eventBuffer.cleanup(), 5 * 60 * 1000);
  const agentRuns = createAgentRunService({
    agentPersistenceService,
    ...(options.agentFactory ? { agentFactory: options.agentFactory } : {}),
    agentRunMetadataService,
    connectionManager,
    createUserClient,
    ...(options.agentModel ? { model: options.agentModel } : {}),
    ...(options.mockEventDelayMs === undefined
      ? {}
      : { eventDelayMs: options.mockEventDelayMs }),
    env,
    ...(jobService ? { jobService } : {}),
    creditService,
    tierGuard,
    viewerService,
  });

  app.addHook("onRequest", async (request, reply) => {
    const corsResult = evaluateCors(request, env.webOrigin);

    if (!corsResult.allowed) {
      return reply.code(403).send({
        message: "Origin not allowed",
      });
    }

    if (corsResult.allowOrigin) {
      reply.header("access-control-allow-origin", corsResult.allowOrigin);
      reply.header("vary", "Origin");
    }

    if (corsResult.isBrowserRequest) {
      reply.header(
        "access-control-allow-methods",
        "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      );
      reply.header(
        "access-control-allow-headers",
        resolveAllowedHeaders(
          request.headers["access-control-request-headers"],
        ),
      );
    }

    if (corsResult.isPreflight) {
      return reply.code(204).send();
    }
  });

  void registerHealthRoutes(app, env);
  void registerAuthRoutes(app, env);
  void registerFontsRoutes(app, { env });
  void registerImageProxyRoute(app);
  void registerRunRoutes(app, agentRuns, {
    agentRunMetadataService,
    auth,
    settingsService,
    threadService,
    viewerService,
  });
  void registerViewerRoutes(app, {
    auth,
    createUserClient,
    creditService,
    viewerService,
  });
  void registerBrandKitRoutes(app, {
    auth,
    brandKitService,
    creditService,
    viewerService,
    admin: getAdminClient(),
  });
  void registerProjectRoutes(app, {
    auth,
    projectService,
    creditService,
    viewerService,
    admin: getAdminClient(),
  });
  void registerEventRoutes(app, {
    auth,
    admin: getAdminClient(),
    viewerService,
  });
  void registerResearchRoutes(app, {
    auth,
    createUserClient,
    researchService,
    viewerService,
  });
  const canvaService = createCanvaService({ getAdminClient: getAdminClient });
  void registerCanvaRoutes(app, { auth, canva: canvaService, canvasService });
  void registerCanvasRoutes(app, {
    auth,
    canvasService,
  });
  void registerSettingsRoutes(app, {
    auth,
    settingsService,
    viewerService,
  });
  void registerModelRoutes(app, env);
  void registerImageModelRoutes(app, { auth, creditService, viewerService });
  void registerVideoModelRoutes(app, { auth, creditService, viewerService });
  void registerChatRoutes(app, {
    auth,
    chatService,
  });
  void registerUploadRoutes(app, {
    auth,
    uploadService,
    viewerService,
  });
  void registerAssetRoutes(app, {
    auth,
    assets: assetLibraryService,
    createUserClient,
    viewerService,
  });
  void registerInspirationRoutes(app, {
    auth,
    assets: assetLibraryService,
    viewerService,
  });
  void registerProviderHealthRoutes(app);
  void registerSubjectsRoutes(app, {
    auth,
    uploadService,
    viewerService,
  });
  void registerDeckRoutes(app, {
    auth,
    uploadService,
    viewerService,
  });
  void registerStoryboardRoutes(app, {
    auth,
    uploadService,
    viewerService,
  });
  void registerGenerateRoutes(app, {
    auth,
    creditService,
    uploadService,
    viewerService,
    ...(jobService ? { jobService } : {}),
    ...(tierGuard ? { tierGuard } : {}),
  });
  void registerCreditRoutes(app, { auth, creditService, viewerService });
  if (jobService) {
    void registerJobRoutes(app, {
      auth,
      createUserClient,
      creditService,
      jobService,
      tierGuard,
      viewerService,
    });
  }
  void registerSkillRoutes(app, { auth, createUserClient, viewerService });
  void registerSkillDistillRoute(app, { auth, createUserClient });
  void registerShareRoutes(app, {
    auth,
    shares: createShareService({
      createUserClient,
      adminClient: getAdminClient(),
    }),
  });
  void registerMemoryRoutes(app, {
    auth,
    memories: createMemoryService({ createUserClient }),
  });
  void registerCommunityRoutes(app, {
    auth,
    createUserClient,
    getAdminClient,
    projectService,
  });
  void registerCommissionRoutes(app, {
    auth,
    commissions: createCommissionService({
      createUserClient,
      credits: creditService,
    }),
    viewerService,
  });
  void registerMarketplaceRoutes(app, {
    auth,
    createUserClient,
    viewerService,
  });

  // 花钱接口限流。放在路由注册之前，对所有请求生效；
  // 只对 COSTLY_ROUTE_PREFIXES 里的路径计数，其他路由零开销。
  const generationLimiter = createRateLimiter(GENERATION_RATE_LIMIT);
  app.addHook("preHandler", async (request, reply) => {
    if (request.method !== "POST" || !isCostlyRoute(request.url)) return;
    const decision = generationLimiter.check(
      rateLimitKey(
        request.headers as Record<string, unknown>,
        request.ip ?? "unknown",
      ),
    );
    if (decision.allowed) return;
    return reply
      .code(429)
      .header("Retry-After", Math.ceil(decision.retryAfterMs / 1000))
      .send({
        error: {
          code: "too_many_attempts",
          message: GENERATION_RATE_LIMIT.message,
        },
      });
  });

  // Self-use deployments have no Lemon Squeezy, but the web client always asks
  // for subscription status — answer it instead of 404ing the billing panel.
  if (!paymentService) {
    void registerSelfUseSubscriptionRoute(app, { auth, viewerService });
  }

  // Payment routes — only registered when Lemon Squeezy is configured.
  // 没配置时也必须回一个能读懂的回答：之前前端点「升级」拿到的是 Fastify 的
  // 裸 404，页面静默无反应，看起来像按钮坏了。
  if (!paymentService) {
    app.post("/api/payments/checkout", async (_request, reply) => {
      return reply.code(501).send({
        error: {
          code: "checkout_unavailable",
          message:
            "在线支付尚未开通：部署方没有配置支付商户密钥。请使用兑换码充值（额度面板 → 我有兑换码）。",
        },
      });
    });
  }

  if (paymentService) {
    void registerPaymentRoutes(app, { auth, paymentService, viewerService });

    if (env.lemonSqueezyWebhookSecret) {
      // Webhook route is registered in an encapsulated plugin so the custom
      // content-type parser (needed for raw body access) does not leak to
      // other routes.
      void app.register(async (webhookScope) => {
        await registerPaymentWebhookRoute(webhookScope, {
          getAdminClient,
          paymentService: paymentService!,
          webhookSecret: env.lemonSqueezyWebhookSecret!,
        });
      });
    }
  }

  return app;
}

type CorsResult = {
  allowed: boolean;
  allowOrigin: string | null;
  isBrowserRequest: boolean;
  isPreflight: boolean;
};

function evaluateCors(request: FastifyRequest, webOrigin: string): CorsResult {
  const origin = request.headers.origin;
  const isPreflight =
    request.method === "OPTIONS" &&
    typeof request.headers["access-control-request-method"] === "string";

  if (!origin) {
    return {
      allowed: true,
      allowOrigin: null,
      isBrowserRequest: false,
      isPreflight,
    };
  }

  if (origin === webOrigin) {
    return {
      allowed: true,
      allowOrigin: origin,
      isBrowserRequest: true,
      isPreflight,
    };
  }

  // The app is served same-origin through a LAN gateway, so the browser's Origin is
  // whatever address the user typed (http://172.29.25.148:8080) while the API only
  // knows its configured one. Reads still worked — a same-origin GET carries no
  // Origin header — and every POST failed with 403, which reads as "creating
  // projects is broken" rather than as a CORS problem. Auth is a bearer token, so
  // no ambient credentials ride along and a private-network origin is safe here.
  if (isSameLanOrigin(origin, request)) {
    return {
      allowed: true,
      allowOrigin: origin,
      isBrowserRequest: true,
      isPreflight,
    };
  }

  if (origin === "null" && isLoopbackHost(request.headers.host)) {
    return {
      allowed: true,
      allowOrigin: origin,
      isBrowserRequest: true,
      isPreflight,
    };
  }

  return {
    allowed: false,
    allowOrigin: null,
    isBrowserRequest: true,
    isPreflight,
  };
}

function isSameLanOrigin(origin: string, request: FastifyRequest): boolean {
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }

  // Behind the gateway the original Host survives as x-forwarded-host; matching it
  // keeps the check tied to the address the browser actually used.
  const forwarded = request.headers["x-forwarded-host"];
  const forwardedHost =
    typeof forwarded === "string" ? forwarded.split(":")[0] : undefined;
  if (forwardedHost && forwardedHost === hostname) {
    return true;
  }

  return isPrivateHostname(hostname);
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1") return true;
  if (/^127\./u.test(host)) return true;
  if (/^10\./u.test(host)) return true;
  if (/^192\.168\./u.test(host)) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./u.test(host);
}

function resolveAllowedHeaders(requestHeaders: string | undefined) {
  return requestHeaders?.trim() || "Content-Type";
}

function isLoopbackHost(host: string | undefined) {
  if (!host) {
    return false;
  }

  if (host.startsWith("[")) {
    return host.startsWith("[::1]");
  }

  const [hostname] = host.split(":");
  return (
    hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1"
  );
}
