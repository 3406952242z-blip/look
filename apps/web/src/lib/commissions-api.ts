export type CommissionCadence = "once" | "daily" | "weekly" | "monthly";

export type Commission = {
  id: string;
  workspaceId: string;
  createdBy: string;
  name: string;
  prompt: string;
  aspectRatio: string;
  cadence: CommissionCadence;
  mode: "recurring" | "once";
  projectId: string | null;
  brandKitId: string | null;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastImageUrl: string | null;
  /** 最近一次运行（含试跑）；试跑不写 lastImageUrl，靠这个显示产物。 */
  lastRun?: {
    status: string;
    imageUrl: string | null;
    createdAt: string;
    durationMs: number | null;
  } | null;
  lastError: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
};

function base(): string {
  return process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "";
}

function authHeaders(accessToken: string): Record<string, string> {
  return { authorization: `Bearer ${accessToken}` };
}

async function unwrap<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = "请求失败";
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchCommissions(
  accessToken: string,
): Promise<Commission[]> {
  const response = await fetch(`${base()}/api/commissions`, {
    headers: authHeaders(accessToken),
  });
  const body = await unwrap<{ commissions: Commission[] }>(response);
  return body.commissions;
}

export async function createCommission(
  accessToken: string,
  input: {
    name: string;
    prompt: string;
    cadence: CommissionCadence;
    aspectRatio?: string;
    projectId?: string | null;
  },
): Promise<Commission> {
  const response = await fetch(`${base()}/api/commissions`, {
    method: "POST",
    headers: {
      ...authHeaders(accessToken),
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const body = await unwrap<{ commission: Commission }>(response);
  return body.commission;
}

export async function updateCommission(
  accessToken: string,
  id: string,
  patch: Partial<
    Pick<
      Commission,
      "name" | "prompt" | "cadence" | "aspectRatio" | "enabled" | "projectId"
    >
  >,
): Promise<Commission> {
  const response = await fetch(`${base()}/api/commissions/${id}`, {
    method: "PATCH",
    headers: {
      ...authHeaders(accessToken),
      "content-type": "application/json",
    },
    body: JSON.stringify(patch),
  });
  const body = await unwrap<{ commission: Commission }>(response);
  return body.commission;
}

export async function deleteCommission(
  accessToken: string,
  id: string,
): Promise<void> {
  const response = await fetch(`${base()}/api/commissions/${id}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) await unwrap(response);
}

export async function runCommission(
  accessToken: string,
  id: string,
): Promise<{ imageUrl: string; commission: Commission }> {
  const response = await fetch(`${base()}/api/commissions/${id}/run`, {
    method: "POST",
    headers: authHeaders(accessToken),
  });
  return unwrap<{ imageUrl: string; commission: Commission }>(response);
}
export type CommissionRun = {
  id: string;
  status: "ok" | "failed" | "test";
  imageUrl: string | null;
  canvasId: string | null;
  error: string | null;
  durationMs: number | null;
  /** 这一跑实际扣掉的积分；试跑与免费模型为 0。 */
  creditsSpent: number;
  model: string | null;
  createdAt: string;
};

export type RunResult = {
  imageUrl: string;
  commission?: Commission;
  canvasId?: string;
  elementId?: string;
  durationMs: number;
  placementWarning?: string;
};

export async function testCommission(
  accessToken: string,
  id: string,
): Promise<RunResult> {
  const response = await fetch(`${base()}/api/commissions/${id}/test`, {
    method: "POST",
    headers: authHeaders(accessToken),
  });
  return unwrap<RunResult>(response);
}

export async function fetchCommissionRuns(
  accessToken: string,
  id: string,
): Promise<CommissionRun[]> {
  const body = await unwrap<{ runs: CommissionRun[] }>(
    await fetch(`${base()}/api/commissions/${id}/runs`, {
      headers: authHeaders(accessToken),
    }),
  );
  return body.runs;
}
