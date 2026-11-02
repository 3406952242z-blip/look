// @credits-system — Credit API routes: balance, transactions, daily claim, admin plan override
import type { FastifyInstance, FastifyReply } from "fastify";

import {
  PLAN_CONFIGS,
  applicationErrorResponseSchema,
  claimDailyResponseSchema,
  creditBalanceResponseSchema,
  creditTransactionsResponseSchema,
  setPlanRequestSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import {
  type CreditService,
  CreditServiceError,
} from "../features/credits/credit-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

export async function registerCreditRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    creditService: CreditService;
    viewerService: ViewerService;
  },
) {
  // GET /api/credits — balance info
  app.get("/api/credits", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const viewer = await options.viewerService.ensureViewer(user);
      const balance = await options.creditService.getBalance(
        viewer.workspace.id,
      );
      const config = PLAN_CONFIGS[balance.plan];

      return reply.code(200).send(
        creditBalanceResponseSchema.parse({
          balance: balance.balance,
          plan: balance.plan,
          dailyClaimed: balance.dailyClaimed,
          limits: {
            maxConcurrentJobs: config.maxConcurrentJobs,
            maxResolution: config.maxResolution,
            monthlyCredits: config.monthlyCredits,
            dailyCredits: config.dailyCredits,
          },
        }),
      );
    } catch (error) {
      return sendCreditError(error, reply, "credit_query_failed");
    }
  });

  // GET /api/credits/transactions — recent transactions
  app.get("/api/credits/transactions", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const viewer = await options.viewerService.ensureViewer(user);
      const query = request.query as { limit?: string };
      const limit = query.limit ? Math.min(parseInt(query.limit, 10), 100) : 20;

      const transactions = await options.creditService.getTransactions(
        viewer.workspace.id,
        limit,
      );

      return reply
        .code(200)
        .send(creditTransactionsResponseSchema.parse({ transactions }));
    } catch (error) {
      return sendCreditError(error, reply, "credit_query_failed");
    }
  });

  // POST /api/credits/claim-daily — claim daily free credits
  app.post("/api/credits/claim-daily", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const viewer = await options.viewerService.ensureViewer(user);
      const result = await options.creditService.claimDailyCredits(
        viewer.workspace.id,
      );

      if (!result.success) {
        return reply.code(200).send(
          claimDailyResponseSchema.parse({
            success: false,
            message:
              "Daily credits already claimed or not available for your plan.",
          }),
        );
      }

      return reply.code(200).send(
        claimDailyResponseSchema.parse({
          success: true,
          balance: result.balance,
        }),
      );
    } catch (error) {
      return sendCreditError(error, reply, "credit_claim_failed");
    }
  });

  // POST /api/credits/redeem — 兑换码入账。
  //
  // 这是「人工收款」地区唯一能落账的充值通道：客户转账 → 后台 mint 一个码 →
  // 客户在应用里兑 → 额度 + 一条 purchase 流水。
  //
  // 限流是必需的，不是可选：码是短字符串，没有限流就等于给了在线暴力猜测的入口。
  // 内存计数只对本进程有效，多实例部署时要换成共享存储。
  const redeemAttempts = new Map<string, number[]>();
  const REDEEM_WINDOW_MS = 10 * 60 * 1000;
  const REDEEM_MAX_ATTEMPTS = 10;

  app.post("/api/credits/redeem", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const now = Date.now();
      const history = (redeemAttempts.get(user.id) ?? []).filter(
        (t) => now - t < REDEEM_WINDOW_MS,
      );
      if (history.length >= REDEEM_MAX_ATTEMPTS) {
        return reply.code(429).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "too_many_attempts",
              message: "尝试次数过多，请过十分钟再试。",
            },
          }),
        );
      }
      history.push(now);
      redeemAttempts.set(user.id, history);

      const body = request.body as { code?: unknown } | null;
      const code = typeof body?.code === "string" ? body.code.trim() : "";
      if (code.length < 4 || code.length > 64) {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: { code: "invalid_code", message: "请输入有效的兑换码。" },
          }),
        );
      }

      const viewer = await options.viewerService.ensureViewer(user);
      const result = await options.creditService.redeemCode(
        viewer.workspace.id,
        user.id,
        code,
      );

      // 兑换成功后清零计数：正常用户不该被自己之前的输错卡住
      redeemAttempts.delete(user.id);

      return reply.code(200).send({
        credits: result.credits,
        balance: result.balance,
        plan: result.plan,
      });
    } catch (error) {
      return sendCreditError(error, reply, "credit_redeem_failed");
    }
  });

  // POST /api/credits/admin/set-plan — 改套餐会直接发月度积分，属于管理员操作。
  // 之前只校验「已登录」，任何新注册用户带 {"plan":"business"} 就能自升套餐并白拿积分。
  // 现在要求：显式配置 ADMIN_USER_IDS 且调用者在名单内，否则 404（不暴露路由存在）。
  app.post("/api/credits/admin/set-plan", async (request, reply) => {
    try {
      const adminIds = (process.env.ADMIN_USER_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);
      if (adminIds.length === 0) {
        return reply.code(404).send({ message: "Not found" });
      }

      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);
      if (!adminIds.includes(user.id)) {
        return reply.code(403).send({ message: "Admin only." });
      }

      const body = setPlanRequestSchema.parse(request.body);
      const viewer = await options.viewerService.ensureViewer(user);

      await options.creditService.updatePlan(viewer.workspace.id, body.plan);

      // Return refreshed balance info
      const balance = await options.creditService.getBalance(
        viewer.workspace.id,
      );
      const config = PLAN_CONFIGS[balance.plan];

      return reply.code(200).send(
        creditBalanceResponseSchema.parse({
          balance: balance.balance,
          plan: balance.plan,
          dailyClaimed: balance.dailyClaimed,
          limits: {
            maxConcurrentJobs: config.maxConcurrentJobs,
            maxResolution: config.maxResolution,
            monthlyCredits: config.monthlyCredits,
            dailyCredits: config.dailyCredits,
          },
        }),
      );
    } catch (error) {
      if (isZodError(error)) {
        return reply
          .code(400)
          .send({ issues: error.issues, message: "Invalid request body" });
      }
      return sendCreditError(error, reply, "credit_plan_update_failed");
    }
  });
}

// ── Helpers ──────────────────────────────────────────────────

function sendUnauthenticated(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

type CreditErrorFallbackCode =
  | "credit_query_failed"
  | "credit_claim_failed"
  | "credit_deduct_failed"
  | "credit_refund_failed"
  | "credit_plan_update_failed"
  | "credit_redeem_failed";

function sendCreditError(
  error: unknown,
  reply: FastifyReply,
  fallbackCode: CreditErrorFallbackCode,
) {
  if (error instanceof CreditServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  // 非预期错误必须留痕：之前这里静默返回 500，客户端只看到
  // "Request failed"，服务端连一条日志都没有，排查全靠猜。
  console.error(`[credits] ${fallbackCode}:`, error);
  return reply.code(500).send(
    applicationErrorResponseSchema.parse({
      error: {
        code: fallbackCode,
        message: "An unexpected error occurred.",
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
