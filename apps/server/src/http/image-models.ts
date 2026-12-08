// @credits-system — Image model list with tier annotations, credit costs, and accessibility flags
import type { FastifyInstance } from "fastify";

import {
  MODEL_MIN_TIER,
  type SubscriptionPlan,
  canAccessModel,
  getImageCreditCost,
} from "@loomic/shared";

import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { CreditService } from "../features/credits/credit-service.js";
import {
  getProviderHealth,
  peekProviderHealth,
  providerConfigState,
  specForProvider,
} from "../generation/provider-catalog.js";
import {
  getAvailableImageModels,
  getDefaultImageModelId,
} from "../generation/providers/registry.js";
import type { RequestAuthenticator } from "../supabase/user.js";
import { createUserSupabaseClientFactory } from "../supabase/user.js";

export async function registerImageModelRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    creditService: CreditService;
    viewerService: ViewerService;
  },
) {
  app.get("/api/image-models", async (request, reply) => {
    // 部署自己说了算：本机装的是千问就返回千问，客户端不该再猜
    const defaultModel = getDefaultImageModelId();
    const models = getAvailableImageModels();

    // Try to authenticate — unauthenticated users still see models
    let userPlan: SubscriptionPlan | null = null;
    let customModel: string | null = null;
    const channelModels: { model: string; label: string }[] = [];
    try {
      const user = await options.auth.authenticate(request);
      if (user) {
        const viewer = await options.viewerService.ensureViewer(user);
        const env = loadServerEnv();
        // balance and the BYO model config are independent — one round trip each,
        // so run them together instead of stacking ~450ms twice.
        const [balance, cfgResult, epResult] = await Promise.all([
          options.creditService.getBalance(viewer.workspace.id),
          (async () => {
            try {
              const client = createUserSupabaseClientFactory(env)(
                user.accessToken,
              );
              return await client
                .from("user_api_configs")
                .select("image_model")
                .eq("user_id", user.id)
                .maybeSingle();
            } catch {
              return { data: null } as const;
            }
          })(),
          // 多渠道里声明过的模型也要能出现在下拉框里，否则分流根本选不到
          (async () => {
            try {
              const client = createUserSupabaseClientFactory(env)(
                user.accessToken,
              );
              return await client
                .from("user_api_endpoints")
                .select("label, models, kind")
                .eq("user_id", user.id)
                // 图片模型清单只取 image 渠道；视频渠道的模型不该出现在生图下拉里
                .eq("kind", "image");
            } catch {
              return { data: null } as const;
            }
          })(),
        ]);
        userPlan = balance.plan;
        const cfg = "data" in cfgResult ? cfgResult.data : null;
        if (cfg?.image_model) customModel = cfg.image_model;

        const epRows = "data" in epResult ? epResult.data : null;
        for (const row of (epRows ?? []) as {
          label: string;
          models: string[] | null;
        }[]) {
          for (const m of row.models ?? []) {
            if (!channelModels.some((x) => x.model === m)) {
              channelModels.push({ model: m, label: row.label });
            }
          }
        }
      }
    } catch {
      // Auth failure is non-fatal — just show models as inaccessible
    }

    // 可用性分两层：档位决定「你能不能选」，key 决定「这台机器能不能打出去」。
    // 原来只算档位，第三方网关 key 401 了模型照样标可用，用户点下去才失败。
    const health = peekProviderHealth();
    // 缓存冷的时候顺手在后台打一轮，别让下拉框等 12 秒
    if (health.size === 0) void getProviderHealth(false).catch(() => undefined);

    const annotated = models.map((m) => {
      const spec = specForProvider(m.provider);
      const config = spec
        ? providerConfigState(spec)
        : { configured: true, missing: [] as string[], key: null, base: "" };
      const liveState = health.get(m.provider)?.state;
      const planOk = userPlan !== null && canAccessModel(userPlan, m.id);
      const reason = !config.configured
        ? "no_key"
        : liveState === "invalid_key"
          ? "key_invalid"
          : liveState === "unreachable"
            ? "unreachable"
            : !planOk
              ? "plan"
              : null;
      return {
        id: m.id,
        displayName: m.displayName,
        description: m.description,
        iconUrl: m.iconUrl,
        provider: m.provider,
        accessible: reason === null,
        reason,
        keyHint: spec?.hint ?? "",
        creditCost: getImageCreditCost(m.id, "hd"),
        minTier: MODEL_MIN_TIER[m.id] ?? "pro",
      };
    });

    if (customModel) {
      annotated.unshift({
        id: customModel,
        displayName: customModel + " · 我的API",
        description: "使用你自己配置的 API 生成（不消耗平台积分）",
        iconUrl: undefined,
        provider: "custom",
        accessible: true,
        reason: null,
        keyHint: "在设置 → 自带 API 里填你自己的服务商地址和 key",
        creditCost: 0,
        minTier: "free",
      });
    }

    for (const channel of channelModels.slice().reverse()) {
      if (annotated.some((m) => m.id === channel.model)) continue;
      annotated.unshift({
        id: channel.model,
        displayName: `${channel.model} · ${channel.label}`,
        description: "走你自己的渠道生成（不消耗平台积分）",
        iconUrl: undefined,
        provider: "custom",
        accessible: true,
        reason: null,
        keyHint: `由「${channel.label}」这个渠道提供`,
        creditCost: 0,
        minTier: "free",
      });
    }

    return reply.code(200).send({ models: annotated, defaultModel });
  });
}
