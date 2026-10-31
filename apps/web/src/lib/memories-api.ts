export type MemoryKind = "background" | "aesthetic" | "collab" | "asset";

export type Memory = {
  id: string;
  kind: MemoryKind;
  content: string;
  source: "manual" | "conversation" | "project";
  scope: "global" | "project";
  projectId: string | null;
  enabled: boolean;
  updatedAt: string;
};

function base(): string {
  return process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "";
}

function headers(token: string, json = false): Record<string, string> {
  return json
    ? { authorization: `Bearer ${token}`, "content-type": "application/json" }
    : { authorization: `Bearer ${token}` };
}

async function unwrap<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = "请求失败";
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep generic
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchMemories(token: string): Promise<Memory[]> {
  const body = await unwrap<{ memories: Memory[] }>(
    await fetch(`${base()}/api/memories`, { headers: headers(token) }),
  );
  return body.memories;
}

export async function createMemory(
  token: string,
  input: { kind: MemoryKind; content: string },
): Promise<Memory> {
  const body = await unwrap<{ memory: Memory }>(
    await fetch(`${base()}/api/memories`, {
      method: "POST",
      headers: headers(token, true),
      body: JSON.stringify(input),
    }),
  );
  return body.memory;
}

export async function updateMemory(
  token: string,
  id: string,
  patch: { content?: string; kind?: MemoryKind; enabled?: boolean },
): Promise<Memory> {
  const body = await unwrap<{ memory: Memory }>(
    await fetch(`${base()}/api/memories/${id}`, {
      method: "PATCH",
      headers: headers(token, true),
      body: JSON.stringify(patch),
    }),
  );
  return body.memory;
}

export async function deleteMemory(token: string, id: string): Promise<void> {
  const response = await fetch(`${base()}/api/memories/${id}`, {
    method: "DELETE",
    headers: headers(token),
  });
  if (!response.ok) await unwrap(response);
}
