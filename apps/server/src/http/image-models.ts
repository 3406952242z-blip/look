// @credits-system — Image model list with tier annotations, credit costs, and accessibility flags
import type { FastifyInstance } from "fastify";

import {
  canAccessModel,
  getImageCreditCost,
  MODEL_MIN_TIER,
  type SubscriptionPlan,
} from "@loomic/shared";

import type { CreditService } from "../features/credits/credit-service.js";
import { getAvailableImageModels } from "../generation/providers/registry.js";
import type { RequestAuthenticator } from "../supabase/user.js";
import { createUserSupabaseClientFactory } from "../supabase/user.js";
import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";

export async function registerImageModelRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    creditService: CreditService;
    viewerService: ViewerService;
  },
) {
  app.get("/api/image-models", async (request, reply) => {
    const models = getAvailableImageModels();

    // Try to authenticate — unauthenticated users still see models
    let userPlan: SubscriptionPlan | null = null;
    let customModel: string | null = null;
    try {
      const user = await options.auth.authenticate(request);
      if (user) {
        const viewer = await options.viewerService.ensureViewer(user);
        const balance = await options.creditService.getBalance(
          viewer.workspace.id,
        );
        userPlan = balance.plan;
        // BYO API: surface the user's own model (uses their key, no credits)
        try {
          const client = createUserSupabaseClientFactory(loadServerEnv())(
            user.accessToken,
          );
          const { data: cfg } = await client
            .from("user_api_configs")
            .select("image_model")
            .eq("user_id", user.id)
            .maybeSingle();
          if (cfg?.image_model) customModel = cfg.image_model;
        } catch {
          /* config lookup non-fatal */
        }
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

    return reply.code(200).send({ models: annotated });
  });
}
