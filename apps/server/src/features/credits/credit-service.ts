// @credits-system — Core credit operations: balance queries, deductions, refunds, grants, plan updates
import type {
  BillingPeriod,
  CreditTransaction,
  SubscriptionPlan,
} from "@loomic/shared";
import { PLAN_CONFIGS } from "@loomic/shared";

import type { AdminSupabaseClient } from "../../supabase/admin.js";

// ── Error ────────────────────────────────────────────────────

export class CreditServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "insufficient_credits"
    | "credit_query_failed"
    | "credit_claim_failed"
    | "credit_deduct_failed"
    | "credit_refund_failed"
    | "credit_plan_update_failed"
    | "code_not_found"
    | "code_expired"
    | "code_exhausted"
    | "code_already_redeemed"
    | "credit_redeem_failed";

  constructor(
    code: CreditServiceError["code"],
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.name = "CreditServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

// ── Types ────────────────────────────────────────────────────

export type BalanceInfo = {
  balance: number;
  plan: SubscriptionPlan;
  dailyClaimed: boolean;
};

export type SubscriptionInfo = {
  plan: SubscriptionPlan;
  billingPeriod: BillingPeriod | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
};

export type RedeemResult = {
  credits: number;
  balance: number;
  plan: SubscriptionPlan;
};

export type CreditService = {
  getBalance(workspaceId: string): Promise<BalanceInfo>;
  deductCredits(
    workspaceId: string,
    userId: string,
    amount: number,
    jobId?: string,
    description?: string,
  ): Promise<string>;
  refundCredits(
    workspaceId: string,
    userId: string,
    amount: number,
    jobId: string,
    description?: string,
  ): Promise<string>;
  claimDailyCredits(
    workspaceId: string,
  ): Promise<{ success: boolean; balance?: number }>;
  getTransactions(
    workspaceId: string,
    limit?: number,
  ): Promise<CreditTransaction[]>;
  getSubscription(workspaceId: string): Promise<SubscriptionInfo>;
  redeemCode(
    workspaceId: string,
    userId: string,
    code: string,
  ): Promise<RedeemResult>;
  updatePlan(workspaceId: string, plan: SubscriptionPlan): Promise<void>;
};

// ── Factory ──────────────────────────────────────────────────

export function createCreditService(options: {
  getAdminClient: () => AdminSupabaseClient;
}): CreditService {
  return {
    async getBalance(workspaceId) {
      const admin = options.getAdminClient();

      const [balanceResult, subscriptionResult, dailyClaimResult] =
        await Promise.all([
          admin
            .from("credit_balances")
            .select("balance")
            .eq("workspace_id", workspaceId)
            .maybeSingle(),
          admin
            .from("subscriptions")
            .select("plan")
            .eq("workspace_id", workspaceId)
            .maybeSingle(),
          admin
            .from("daily_credit_claims")
            .select("id")
            .eq("workspace_id", workspaceId)
            .eq("claim_date", new Date().toISOString().slice(0, 10))
            .maybeSingle(),
        ]);

      if (balanceResult.error || subscriptionResult.error) {
        throw new CreditServiceError(
          "credit_query_failed",
          "Failed to query credit balance.",
          500,
        );
      }

      return {
        balance: balanceResult.data?.balance ?? 0,
        plan: (subscriptionResult.data?.plan as SubscriptionPlan) ?? "free",
        dailyClaimed: dailyClaimResult.data !== null,
      };
    },

    async deductCredits(workspaceId, userId, amount, jobId, description) {
      const admin = options.getAdminClient();

      const { data, error } = await admin.rpc("deduct_credits", {
        p_workspace_id: workspaceId,
        p_user_id: userId,
        p_amount: amount,
        p_job_id: (jobId ?? null) as string,
        p_description: (description ?? null) as string,
      });

      if (error) {
        if (error.message?.includes("INSUFFICIENT_CREDITS")) {
          throw new CreditServiceError(
            "insufficient_credits",
            "Not enough credits to perform this action.",
            402,
          );
        }
        throw new CreditServiceError(
          "credit_deduct_failed",
          `Failed to deduct credits: ${error.message}`,
          500,
        );
      }

      return data as string;
    },

    async refundCredits(workspaceId, userId, amount, jobId, description) {
      const admin = options.getAdminClient();

      const { data, error } = await admin.rpc("refund_credits", {
        p_workspace_id: workspaceId,
        p_user_id: userId,
        p_amount: amount,
        p_job_id: jobId ?? null,
        p_description: description ?? null,
      });

      if (error) {
        throw new CreditServiceError(
          "credit_refund_failed",
          `Failed to refund credits: ${error.message}`,
          500,
        );
      }

      return data as string;
    },

    async claimDailyCredits(workspaceId) {
      const admin = options.getAdminClient();

      // Determine the workspace's plan
      const { data: sub, error: subError } = await admin
        .from("subscriptions")
        .select("plan")
        .eq("workspace_id", workspaceId)
        .maybeSingle();

      if (subError) {
        throw new CreditServiceError(
          "credit_claim_failed",
          "Failed to query subscription.",
          500,
        );
      }

      const plan = (sub?.plan as SubscriptionPlan) ?? "free";
      const config = PLAN_CONFIGS[plan];

      if (config.dailyCredits <= 0) {
        return { success: false };
      }

      const { data: claimed, error: claimError } = await admin.rpc(
        "claim_daily_credits",
        {
          p_workspace_id: workspaceId,
          p_amount: config.dailyCredits,
        },
      );

      if (claimError) {
        throw new CreditServiceError(
          "credit_claim_failed",
          `Failed to claim daily credits: ${claimError.message}`,
          500,
        );
      }

      if (!claimed) {
        return { success: false };
      }

      // Fetch updated balance
      const { data: balanceRow } = await admin
        .from("credit_balances")
        .select("balance")
        .eq("workspace_id", workspaceId)
        .maybeSingle();

      return {
        success: true,
        balance: balanceRow?.balance ?? 0,
      };
    },

    async getTransactions(workspaceId, limit = 20) {
      const admin = options.getAdminClient();
      const safeLimit = Math.min(Math.max(limit, 1), 100);

      const { data, error } = await admin
        .from("credit_transactions")
        .select(
          "id, transaction_type, amount, balance_after, job_id, description, created_at",
        )
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(safeLimit);

      if (error) {
        throw new CreditServiceError(
          "credit_query_failed",
          "Failed to query transactions.",
          500,
        );
      }

      return (data ?? []) as CreditTransaction[];
    },

    async getSubscription(workspaceId) {
      const admin = options.getAdminClient();

      const { data, error } = await admin
        .from("subscriptions")
        .select(
          "plan, billing_period, stripe_customer_id, stripe_subscription_id, current_period_start, current_period_end, canceled_at",
        )
        .eq("workspace_id", workspaceId)
        .maybeSingle();

      if (error) {
        throw new CreditServiceError(
          "credit_query_failed",
          "Failed to query subscription.",
          500,
        );
      }

      return {
        plan: (data?.plan as SubscriptionPlan) ?? "free",
        billingPeriod: (data?.billing_period as BillingPeriod) ?? null,
        stripeCustomerId: data?.stripe_customer_id ?? null,
        stripeSubscriptionId: data?.stripe_subscription_id ?? null,
        currentPeriodStart: data?.current_period_start ?? null,
        currentPeriodEnd: data?.current_period_end ?? null,
        canceledAt: data?.canceled_at ?? null,
      };
    },

    async redeemCode(workspaceId, userId, code) {
      const admin = options.getAdminClient();

      // 新 RPC 还没进 supabase 生成的 Database 类型。这里只把「返回值」断言掉，
      // 必须保持 admin.rpc(…) 这种成员调用写法：先把方法取到变量再调用会丢 this，
      // supabase-js 内部随即抛 TypeError，而外层会把一切非 CreditServiceError
      // 吞成 500「An unexpected error occurred」——查起来像业务错，其实是绑定丢错。
      const { data, error } = (await admin.rpc(
        "redeem_credit_code" as never,
        {
          p_code: code,
          p_workspace_id: workspaceId,
          p_user_id: userId,
        } as never,
      )) as { data: unknown; error: { message?: string } | null };

      if (error) {
        // 数据库用 RAISE EXCEPTION 表达业务拒绝，PostgREST 把消息原样带回来。
        // 这几个码要翻成用户能看懂的状态，而不是一律 500。
        const message = error.message ?? "";
        if (message.includes("CODE_NOT_FOUND")) {
          throw new CreditServiceError(
            "code_not_found",
            "这个兑换码不存在。",
            404,
          );
        }
        if (message.includes("CODE_EXPIRED")) {
          throw new CreditServiceError(
            "code_expired",
            "这个兑换码已过期。",
            410,
          );
        }
        if (message.includes("CODE_EXHAUSTED")) {
          throw new CreditServiceError(
            "code_exhausted",
            "这个兑换码已被用完。",
            410,
          );
        }
        if (message.includes("CODE_ALREADY_REDEEMED")) {
          throw new CreditServiceError(
            "code_already_redeemed",
            "这个兑换码你已经兑换过了。",
            409,
          );
        }
        throw new CreditServiceError(
          "credit_redeem_failed",
          `兑换失败：${message}`,
          500,
        );
      }

      const payload = (data ?? {}) as {
        credits?: number;
        balance?: number;
        plan?: SubscriptionPlan;
      };

      return {
        credits: payload.credits ?? 0,
        balance: payload.balance ?? 0,
        plan: payload.plan ?? "free",
      };
    },

    async updatePlan(workspaceId, plan) {
      const admin = options.getAdminClient();
      const config = PLAN_CONFIGS[plan];

      // Atomic plan update + credit grant via RPC to avoid read-then-write race condition.
      // The RPC uses FOR UPDATE row locking so concurrent deductions cannot be overwritten.
      // TODO: Remove `as any` after running `supabase gen types` to regenerate database.ts
      const { error } = await (admin.rpc as any)("grant_plan_credits", {
        p_workspace_id: workspaceId,
        p_plan: plan,
        p_credits: config.monthlyCredits,
      });

      if (error) {
        throw new CreditServiceError(
          "credit_plan_update_failed",
          `Failed to update plan: ${error.message}`,
          500,
        );
      }
    },
  };
}
