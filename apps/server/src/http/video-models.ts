// @credits-system — Video model list with tier annotations, credit costs, and accessibility flags
import type { FastifyInstance } from "fastify";

import {
  MODEL_MIN_TIER,
  type SubscriptionPlan,
  canAccessModel,
  getVideoCreditCost,
} from "@loomic/shared";

import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { CreditService } from "../features/credits/credit-service.js";
import { getAvailableVideoModels } from "../generation/providers/registry.js";
import { createUserSupabaseClientFactory } from "../supabase/user.js";
import type { RequestAuthenticator } from "../supabase/user.js";

export async function registerVideoModelRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    creditService: CreditService;
    viewerService: ViewerService;
  },
) {
  const createUserClient = createUserSupabaseClientFactory(loadServerEnv());

  app.get("/api/video-models", async (request, reply) => {
    const models = getAvailableVideoModels();

    // Try to authenticate — unauthenticated users still see models
    let userPlan: SubscriptionPlan | null = null;
    let user: Awaited<ReturnType<typeof options.auth.authenticate>> | null = null;
    try {
      user = await options.auth.authenticate(request);
      if (user) {
        const viewer = await options.viewerService.ensureViewer(user);
        const balance = await options.creditService.getBalance(
          viewer.workspace.id,
        );
        userPlan = balance.plan;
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
      creditCost: getVideoCreditCost(m.id),
      minTier: MODEL_MIN_TIER[m.id] ?? "pro",
      capabilities: m.capabilities,
      limits: m.limits,
      pricing: m.pricing,
    }));

    // 用户自己配的视频渠道：模型名原样列出来，可访问，不占额度。
    // 这些模型不在任何 plan 的白名单里，所以 canAccessModel 必然是 false，
    // 得显式标 accessible —— 否则界面上灰一片，用户以为配了没用。
    if (user) {
      try {
        const client = createUserClient(user.accessToken);
        const { data } = await client
          .from("user_api_endpoints")
          .select("label, models")
          .eq("user_id", user.id)
          .eq("kind", "video");
        const seen = new Set(annotated.map((m) => m.id));
        for (const row of data ?? []) {
          for (const modelId of (row.models as string[] | null) ?? []) {
            if (seen.has(modelId)) continue;
            seen.add(modelId);
            annotated.push({
              id: modelId,
              displayName: modelId,
              description: `自定义渠道 · ${row.label as string}`,
              provider: "custom",
              accessible: true,
              creditCost: 0,
              minTier: "free",
              capabilities: undefined,
              limits: undefined,
              pricing: undefined,
            } as unknown as (typeof annotated)[number]);
          }
        }
      } catch {
        // 自定义渠道读不到就当没有，官方模型照常返回
      }
    }

    return reply.code(200).send({ models: annotated });
  });
}