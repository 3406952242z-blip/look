// @credits-system — Plan quota: 项目数 / 品牌套件数 的硬性上限（PLAN_CONFIGS 的唯一执行点）
//
// 定价页承诺 maxProjects / maxBrandKits，代码里必须真有闸门，否则免费用户无限制、
// 付费页等于说谎。所有创建入口（HTTP 路由 + agent 工具）都应走 assertQuota。

import type { SubscriptionPlan } from "@loomic/shared";
import { PLAN_CONFIGS } from "@loomic/shared";

import type { AdminSupabaseClient } from "../../supabase/admin.js";

export type QuotaKind = "projects" | "brand_kits";

export type PlanLimitErrorCode =
  | "project_limit_reached"
  | "brand_kit_limit_reached";

const TABLE_BY_KIND = {
  projects: "projects",
  brand_kits: "brand_kits",
} as const;

/**
 * 两张表的归属列不同：projects 属于 workspace，brand_kits 属于 user（见库表结构）。
 * 用错列会算出 0 条，闸门静默失效——所以这里显式写死。
 */
const OWNER_COLUMN = {
  projects: "workspace_id",
  brand_kits: "user_id",
} as const;

export type QuotaOwner = {
  workspaceId: string;
  userId: string;
};

const CODE_BY_KIND = {
  projects: "project_limit_reached",
  brand_kits: "brand_kit_limit_reached",
} as const;

const LABEL_BY_KIND = {
  projects: "projects",
  brand_kits: "brand kits",
} as const;

export class PlanLimitError extends Error {
  readonly code: PlanLimitErrorCode;
  readonly statusCode = 403;
  readonly limit: number;
  readonly used: number;
  readonly plan: SubscriptionPlan;

  constructor(
    kind: QuotaKind,
    limit: number,
    used: number,
    plan: SubscriptionPlan,
  ) {
    super(
      `Your ${plan} plan allows ${limit} ${LABEL_BY_KIND[kind]} (currently ${used}). Please upgrade your plan.`,
    );
    this.name = "PlanLimitError";
    this.code = CODE_BY_KIND[kind];
    this.limit = limit;
    this.used = used;
    this.plan = plan;
  }
}

/** -1 表示不限量。 */
export function quotaFor(plan: SubscriptionPlan, kind: QuotaKind): number {
  const config = PLAN_CONFIGS[plan];
  return kind === "projects" ? config.maxProjects : config.maxBrandKits;
}

/**
 * 在创建之前调用。超限直接抛 PlanLimitError（403）。
 * 计数用 admin client：RLS 下的用户视图可能漏掉历史行，导致上限比实际松。
 */
export async function assertQuota(
  admin: AdminSupabaseClient,
  owner: QuotaOwner,
  plan: SubscriptionPlan,
  kind: QuotaKind,
): Promise<void> {
  const limit = quotaFor(plan, kind);
  if (limit < 0) return;

  const ownerValue = kind === "projects" ? owner.workspaceId : owner.userId;

  const { count, error } = await admin
    .from(TABLE_BY_KIND[kind])
    .select("id", { count: "exact", head: true })
    .eq(OWNER_COLUMN[kind], ownerValue);

  // 查不出计数时宁可放行也不误伤：配额是商业策略，不是安全边界。
  if (error) return;

  const used = count ?? 0;
  if (used >= limit) {
    throw new PlanLimitError(kind, limit, used, plan);
  }
}
