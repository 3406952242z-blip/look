/**
 * 可画（Canva）连接器。
 *
 * 只做两件事：把用户的设计列出来、把某个设计导出成 PPTX 拿回来。
 * 剩下的分层在 pptx-layers.ts 里做 —— 导出的是可画自己的结构，不是截图，所以文字还是文字。
 *
 * 令牌走 OAuth（Connect API），存在 canva_connections 里，只允许服务端读。
 */

const API = "https://api.canva.com/rest/v1";

export type CanvaToken = {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: string | null;
};

export type CanvaDesign = {
  id: string;
  title: string;
  thumbnailUrl?: string;
  updatedAt?: string;
};

type Fetcher = typeof fetch;

export class CanvaError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_connected"
      | "token_expired"
      | "api_error"
      | "export_failed",
  ) {
    super(message);
  }
}

async function canvaFetch(
  fetcher: Fetcher,
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetcher(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401)
    throw new CanvaError("canva token expired", "token_expired");
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new CanvaError(
      `canva ${path} ${response.status}: ${body.slice(0, 200)}`,
      "api_error",
    );
  }
  return response.json();
}

export async function listDesigns(
  token: string,
  options: { query?: string; limit?: number } = {},
  fetcher: Fetcher = fetch,
): Promise<CanvaDesign[]> {
  const params = new URLSearchParams({
    limit: String(Math.min(100, options.limit ?? 20)),
  });
  if (options.query) params.set("query", options.query);
  type DesignRef = {
    id: string;
    title?: string;
    thumbnail?: { url?: string };
    updated_at?: number;
  };
  const data = (await canvaFetch(fetcher, token, `/designs?${params}`)) as {
    items?: { design?: DesignRef }[];
  };
  return (data.items ?? [])
    .map((item) => item.design)
    .filter((design): design is DesignRef => Boolean(design?.id))
    .map((design) => ({
      id: design.id,
      title: design.title ?? "(untitled)",
      ...(design.thumbnail?.url ? { thumbnailUrl: design.thumbnail.url } : {}),
      ...(design.updated_at
        ? { updatedAt: new Date(design.updated_at * 1000).toISOString() }
        : {}),
    }));
}

/**
 * 导出设计并下载。
 * Canva 的导出是异步作业：先建作业，再轮询，最后从 urls[] 下载。
 */
export async function exportDesign(
  token: string,
  designId: string,
  options: { format?: "pptx" | "pdf" | "png"; timeoutMs?: number } = {},
  fetcher: Fetcher = fetch,
): Promise<{ bytes: Buffer; format: string }> {
  const format = options.format ?? "pptx";
  const created = (await canvaFetch(fetcher, token, "/exports", {
    method: "POST",
    body: JSON.stringify({ design_id: designId, format: { type: format } }),
  })) as { job?: { id?: string } };
  const jobId = created.job?.id;
  if (!jobId)
    throw new CanvaError("canva export job not created", "export_failed");

  const deadline = Date.now() + (options.timeoutMs ?? 120_000);
  let url: string | undefined;
  while (Date.now() < deadline) {
    const status = (await canvaFetch(fetcher, token, `/exports/${jobId}`)) as {
      job?: { status?: string; urls?: string[]; error?: { message?: string } };
    };
    const state = status.job?.status;
    if (state === "success") {
      url = status.job?.urls?.[0];
      break;
    }
    if (state === "failed") {
      throw new CanvaError(
        status.job?.error?.message ?? "canva export failed",
        "export_failed",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  if (!url) throw new CanvaError("canva export timed out", "export_failed");

  const file = await fetcher(url);
  if (!file.ok)
    throw new CanvaError(`download ${file.status}`, "export_failed");
  return { bytes: Buffer.from(await file.arrayBuffer()), format };
}

/** 用 refresh_token 换新令牌（client_id/secret 来自环境变量） */
export async function refreshToken(
  refresh: string,
  fetcher: Fetcher = fetch,
): Promise<CanvaToken> {
  const clientId = process.env.CANVA_CLIENT_ID ?? "";
  const clientSecret = process.env.CANVA_CLIENT_SECRET ?? "";
  if (!clientId || !clientSecret)
    throw new CanvaError("canva client not configured", "not_connected");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refresh,
  });
  const response = await fetcher("https://api.canva.com/rest/v1/oauth/token", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!response.ok)
    throw new CanvaError("canva refresh failed", "token_expired");
  const data = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token)
    throw new CanvaError("canva refresh returned no token", "token_expired");
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refresh,
    expiresAt: new Date(
      Date.now() + (data.expires_in ?? 3600) * 1000,
    ).toISOString(),
  };
}

/**
 * 把我们的分层 PSD 推进可画（Canva 官方支持的导入格式之一）。
 *
 * 请求格式比较挑：body 是裸字节（application/octet-stream），元数据塞在 Import-Metadata 头里，
 * 标题必须 base64（否则中文/emoji 在 header 里会炸）。所以这段单独测过。
 */
export async function importDesign(
  token: string,
  input: { bytes: Buffer; mimeType: string; title: string },
  options: { timeoutMs?: number } = {},
  fetcher: Fetcher = fetch,
): Promise<{ designId: string | null; url: string | null }> {
  const metadata = JSON.stringify({
    // header 只允许 ASCII，中文标题必须转码
    title_base64: Buffer.from(input.title.slice(0, 50), "utf8").toString(
      "base64",
    ),
    mime_type: input.mimeType,
  });
  const created = (await canvaFetch(fetcher, token, "/imports", {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      "import-metadata": metadata,
    },
    body: input.bytes as unknown as BodyInit,
  })) as { job?: { id?: string } };
  const jobId = created.job?.id;
  if (!jobId) throw new CanvaError("canva import job not created", "api_error");

  const deadline = Date.now() + (options.timeoutMs ?? 180_000);
  while (Date.now() < deadline) {
    const status = (await canvaFetch(fetcher, token, `/imports/${jobId}`)) as {
      job?: {
        status?: string;
        result?: { design?: { id?: string; url?: string } };
        design?: { id?: string; url?: string };
        error?: { message?: string };
      };
    };
    const state = status.job?.status;
    if (state === "success" || state === "completed") {
      const design = status.job?.result?.design ?? status.job?.design;
      return { designId: design?.id ?? null, url: design?.url ?? null };
    }
    if (state === "failed") {
      throw new CanvaError(
        status.job?.error?.message ?? "canva import failed",
        "api_error",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new CanvaError("canva import timed out", "api_error");
}
