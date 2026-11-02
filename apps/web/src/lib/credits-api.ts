// @credits-system — Frontend API client for credit balance, transactions, daily claim, admin ops
import type {
  ClaimDailyResponse,
  CreditBalanceResponse,
  CreditTransactionsResponse,
  SubscriptionPlan,
} from "@loomic/shared";

import { getServerBaseUrl } from "./env";
import { ApiApplicationError, ApiAuthError } from "./server-api";

// ── Helpers ──────────────────────────────────────────────────

function authHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

function authJsonHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
  };
}

async function handleErrorResponse(response: Response): Promise<never> {
  if (response.status === 401) {
    throw new ApiAuthError();
  }
  const body = await response.json().catch(() => null);
  const code = body?.error?.code ?? "application_error";
  const message = body?.error?.message ?? "Request failed";
  throw new ApiApplicationError(code, message);
}

// ── Credit APIs ──────────────────────────────────────────────

export async function fetchCredits(
  accessToken: string,
): Promise<CreditBalanceResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/credits`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as CreditBalanceResponse;
}

export async function fetchCreditTransactions(
  accessToken: string,
  limit = 20,
): Promise<CreditTransactionsResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/credits/transactions?limit=${limit}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as CreditTransactionsResponse;
}

export async function claimDailyCredits(
  accessToken: string,
): Promise<ClaimDailyResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/credits/claim-daily`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ClaimDailyResponse;
}

export async function adminSetPlan(
  accessToken: string,
  plan: SubscriptionPlan,
): Promise<CreditBalanceResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/credits/admin/set-plan`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ plan }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as CreditBalanceResponse;
}

export type RedeemCodeResponse = {
  credits: number;
  balance: number;
  plan: SubscriptionPlan;
};

/**
 * 兑换码入账。400/404/409/410 都是业务拒绝，错误文案由服务端给（中文），
 * 直接拿 error.message 展示即可，不要在这里再翻一次。
 */
export async function redeemCreditCode(
  accessToken: string,
  code: string,
): Promise<RedeemCodeResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/credits/redeem`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ code }),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as RedeemCodeResponse;
}
