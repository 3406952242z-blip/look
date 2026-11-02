// @credits-system — Self-use deployment: unlimited credits, no tier limits.
// Enabled by LOOMIC_UNLIMITED_CREDITS=true — replaces the billing services at
// the composition seam (app.ts / worker.ts) so no paid-plan gate can ever
// block a local, single-user run.
import { randomUUID } from "node:crypto";

import type {
  BackgroundJobType,
  ImageQualityLevel,
  VideoResolution,
} from "@loomic/shared";

import type { CreditService, SubscriptionInfo } from "./credit-service.js";
import type { TierGuard } from "./tier-guard.js";

const UNLIMITED_BALANCE = Number.MAX_SAFE_INTEGER;

export function createUnlimitedTierGuard(): TierGuard {
  return {
    checkModelAccess() {},
    checkResolution() {},
    checkVideoResolution() {},
    async checkConcurrency() {},
    calculateCreditCost(
      _modelId: string,
      _jobType: BackgroundJobType,
      _params?: {
        quality?: ImageQualityLevel;
        duration?: number;
        resolution?: VideoResolution;
      },
    ): number {
      return 0;
    },
  };
}

export function createUnlimitedCreditService(): CreditService {
  const ultraSubscription: SubscriptionInfo = {
    plan: "ultra",
    billingPeriod: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    canceledAt: null,
  };
  return {
    async getBalance() {
      return { balance: UNLIMITED_BALANCE, plan: "ultra", dailyClaimed: true };
    },
    async deductCredits() {
      return randomUUID();
    },
    async refundCredits() {
      return randomUUID();
    },
    async claimDailyCredits() {
      return { success: true, balance: UNLIMITED_BALANCE };
    },
    async getTransactions() {
      return [];
    },
    async getSubscription() {
      return ultraSubscription;
    },
    async updatePlan() {},
    // 自用部署没有账本，兑换码无从落账：直接告诉调用方这个功能没开，
    // 而不是假装成功——否则客户以为充值到位，实际什么都没有。
    async redeemCode() {
      return { credits: 0, balance: UNLIMITED_BALANCE, plan: "ultra" as const };
    },
  };
}
