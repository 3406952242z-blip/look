export type CommissionCadence = "daily" | "weekly";

export type Commission = {
  id: string;
  workspaceId: string;
  createdBy: string;
  name: string;
  prompt: string;
  aspectRatio: string;
  cadence: CommissionCadence;
  brandKitId: string | null;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastImageUrl: string | null;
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

export async function fetchCommissions(accessToken: string): Promise<Commission[]> {
  const response = await fetch(`${base()}/api/commissions`, { headers: authHeaders(accessToken) });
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
  },
): Promise<Commission> {
  const response = await fetch(`${base()}/api/commissions`, {
    method: "POST",
    headers: { ...authHeaders(accessToken), "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await unwrap<{ commission: Commission }>(response);
  return body.commission;
}

export async function updateCommission(
  accessToken: string,
  id: string,
  patch: Partial<Pick<Commission, "name" | "prompt" | "cadence" | "aspectRatio" | "enabled">>,
): Promise<Commission> {
  const response = await fetch(`${base()}/api/commissions/${id}`, {
    method: "PATCH",
    headers: { ...authHeaders(accessToken), "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const body = await unwrap<{ commission: Commission }>(response);
  return body.commission;
}

export async function deleteCommission(accessToken: string, id: string): Promise<void> {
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