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
    try {
      const user = await options.auth.authenticate(request);
      if (user) {
        const viewer = await options.viewerService.ensureViewer(user);
        const env = loadServerEnv();
        // balance and the BYO model config are independent — one round trip each,
        // so run them together instead of stacking ~450ms twice.
        const [balance, cfgResult] = await Promise.all([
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
        ]);
        userPlan = balance.plan;
        const cfg = "data" in cfgResult ? cfgResult.data : null;
        if (cfg?.image_model) customModel = cfg.image_model;
      }
    } catch {
      // Auth failure is non-fatal — just show models as inaccessible
    }

    const annotated = models.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      description: m.description,
      iconUrl: m.iconUrl,
      provider: m.provider,
      accessible: userPlan !== null && canAccessModel(userPlan, m.id),
      creditCost: getImageCreditCost(m.id, "hd"),
      minTier: MODEL_MIN_TIER[m.id] ?? "pro",
    }));

    if (customModel) {
      annotated.unshift({
        id: customModel,
        displayName: customModel + " · 我的API",
        description: "使用你自己配置的 API 生成（不消耗平台积分）",
        iconUrl: undefined,
        provider: "custom",
        accessible: true,
        creditCost: 0,
        minTier: "free",
      });
    }

    return reply.code(200).send({ models: annotated, defaultModel });
  });
}
