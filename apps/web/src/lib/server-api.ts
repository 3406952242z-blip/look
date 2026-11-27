import type {
  AssetSignedUrlResponse,
  CanvasDetail,
  ChatMessageCreateRequest,
  JobResponse,
  MarketplaceDetail,
  MarketplaceSearchResponse,
  MessageCreateResponse,
  MessageListResponse,
  ModelListResponse,
  ProfileUpdateResponse,
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectListResponse,
  ProjectUpdateRequest,
  RunCreateRequest,
  RunCreateResponse,
  SessionCreateResponse,
  SessionListResponse,
  SkillCategory,
  SkillCreateRequest,
  SkillDetailResponse,
  SkillListResponse,
  SkillUpdateRequest,
  UploadResponse,
  ViewerResponse,
  WorkspaceSettingsResponse,
  WorkspaceSkillListResponse,
} from "@loomic/shared";

import { dedupeRequest } from "./dedupe-request";
import { getServerBaseUrl } from "./env";

// --- Error types ---

export class ApiAuthError extends Error {
  constructor(message = "unauthorized") {
    super(message);
    this.name = "ApiAuthError";
  }
}

export class ApiApplicationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiApplicationError";
    this.code = code;
  }
}

export type ProjectConnector = {
  id: string;
  workspace_id: string;
  name: string;
  url: string;
  kind: "web" | "notion" | "feishu";
  created_at: string;
  updated_at: string;
};

export type DesignResearchReport = {
  id: string;
  project_id: string;
  created_by: string;
  query: string;
  sources: string[];
  results: Record<string, unknown>;
  created_at: string;
};

export async function fetchConnectors(
  accessToken: string,
): Promise<{ connectors: ProjectConnector[] }> {
  const response = await fetch(`${getServerBaseUrl()}/api/connectors`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { connectors: ProjectConnector[] };
}

export async function createConnector(
  accessToken: string,
  data: { name: string; url: string; kind: ProjectConnector["kind"] },
): Promise<{ connector: ProjectConnector }> {
  const response = await fetch(`${getServerBaseUrl()}/api/connectors`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { connector: ProjectConnector };
}

export async function deleteConnector(
  accessToken: string,
  connectorId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/connectors/${connectorId}`,
    { method: "DELETE", headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function testConnector(
  accessToken: string,
  connectorId: string,
): Promise<{ ok: boolean; status: number; title?: string; error?: string }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/connectors/${connectorId}/test`,
    { method: "POST", headers: authHeaders(accessToken) },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 422)
    return handleErrorResponse(response);
  return body as {
    ok: boolean;
    status: number;
    title?: string;
    error?: string;
  };
}

export async function fetchResearchReports(
  accessToken: string,
  projectId: string,
): Promise<{ reports: DesignResearchReport[] }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}/research-reports`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { reports: DesignResearchReport[] };
}

export async function createRun(
  payload: RunCreateRequest,
  options?: { accessToken?: string },
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (options?.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const response = await fetch(`${getServerBaseUrl()}/api/agent/runs`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Run creation failed with status ${response.status}`);
  }

  return (await response.json()) as RunCreateResponse;
}

// --- Authenticated API ---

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

export async function fetchViewer(
  accessToken: string,
): Promise<ViewerResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/viewer`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ViewerResponse;
}

export async function fetchProjects(
  accessToken: string,
): Promise<ProjectListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/projects`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProjectListResponse;
}

export async function createProject(
  accessToken: string,
  data: ProjectCreateRequest,
): Promise<ProjectCreateResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/projects`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProjectCreateResponse;
}

export async function deleteProject(
  accessToken: string,
  projectId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchProject(
  accessToken: string,
  projectId: string,
): Promise<{
  project: { id: string; name: string; brand_kit_id: string | null };
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    project: { id: string; name: string; brand_kit_id: string | null };
  };
}

export async function updateProject(
  accessToken: string,
  projectId: string,
  data: ProjectUpdateRequest,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(data),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Canvas API ---

export async function fetchCanvas(
  accessToken: string,
  canvasId: string,
): Promise<{ canvas: CanvasDetail }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { canvas: CanvasDetail };
}

export async function saveCanvas(
  accessToken: string,
  canvasId: string,
  content: {
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  },
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}`,
    {
      method: "PUT",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ content }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

/**
 * 把画布当前内容存成一个版本快照。
 *
 * 与「分享面板发布版本」调的是同一个接口，区别只在调用者意图：
 * 那是用户手动发的里程碑，这是本地自动兜底。label 会告诉用户是哪种。
 */
export async function publishCanvasVersion(
  accessToken: string,
  canvasId: string,
  label: string,
): Promise<{ id: string; label: string; createdAt: string }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/versions`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ label }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    id: string;
    label: string;
    createdAt: string;
  };
}

export type CanvasComment = {
  id: string;
  elementId: string | null;
  x: number | null;
  y: number | null;
  authorName: string;
  body: string;
  resolved: boolean;
  createdAt: string;
};

/** 画布上的自用批注（给自己留话，不是给甲方的评审） */
export async function listCanvasComments(
  accessToken: string,
  canvasId: string,
): Promise<CanvasComment[]> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/comments`,
    { headers: authJsonHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  const data = (await response.json()) as { comments: CanvasComment[] };
  return data.comments ?? [];
}

export async function createCanvasComment(
  accessToken: string,
  canvasId: string,
  input: { body: string; x?: number | null; y?: number | null },
): Promise<CanvasComment> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/comments`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as CanvasComment;
}

export async function resolveCanvasComment(
  accessToken: string,
  canvasId: string,
  commentId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/comments/${commentId}/resolve`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      // 必须带个 body：authJsonHeaders 声明了 application/json，
      // Fastify 见「JSON 类型 + 空 body」直接 400 (FST_ERR_CTP_EMPTY_JSON_BODY)。
      body: JSON.stringify({}),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function uploadThumbnail(
  accessToken: string,
  projectId: string,
  blob: Blob,
): Promise<void> {
  const formData = new FormData();
  formData.append("file", blob, "thumbnail.webp");
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}/thumbnail`,
    {
      method: "PUT",
      headers: authHeaders(accessToken),
      body: formData,
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Settings API ---

export async function updateProfile(
  accessToken: string,
  data: { displayName: string },
): Promise<ProfileUpdateResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/viewer/profile`, {
    method: "PATCH",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProfileUpdateResponse;
}

export async function fetchWorkspaceSettings(
  accessToken: string,
): Promise<WorkspaceSettingsResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspace/settings`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSettingsResponse;
}

export async function updateWorkspaceSettings(
  accessToken: string,
  data: { defaultModel: string },
): Promise<WorkspaceSettingsResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspace/settings`, {
    method: "PUT",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSettingsResponse;
}

export async function fetchModels(): Promise<ModelListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch models: ${response.status}`);
  }
  return (await response.json()) as ModelListResponse;
}

// --- Provider status (P0 设置页可视化) ---

export type ProviderStatus = {
  id: string;
  name: string;
  role: string;
  configured: boolean;
  baseUrl: string | null;
  keyHint: string | null;
  modelCount: number;
  envVars: string;
  reserved: boolean;
};

export async function fetchProviderStatus(): Promise<{
  providers: ProviderStatus[];
}> {
  const response = await fetch(`${getServerBaseUrl()}/api/providers/status`);
  if (!response.ok) {
    throw new Error(`Failed to fetch provider status: ${response.status}`);
  }
  return (await response.json()) as { providers: ProviderStatus[] };
}

// --- Chat Session API ---

export function fetchSessions(
  accessToken: string,
  canvasId: string,
): Promise<SessionListResponse> {
  return dedupeRequest(`sessions:${canvasId}`, async () => {
    const response = await fetch(
      `${getServerBaseUrl()}/api/canvases/${canvasId}/sessions`,
      { headers: authHeaders(accessToken) },
    );
    if (!response.ok) return handleErrorResponse(response);
    return (await response.json()) as SessionListResponse;
  });
}

export async function createSession(
  accessToken: string,
  canvasId: string,
  title?: string,
): Promise<SessionCreateResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/sessions`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(title ? { title } : {}),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SessionCreateResponse;
}

export async function updateSessionTitle(
  accessToken: string,
  sessionId: string,
  title: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ title }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function deleteSession(
  accessToken: string,
  sessionId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchMessages(
  accessToken: string,
  sessionId: string,
): Promise<MessageListResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}/messages`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MessageListResponse;
}

export async function saveMessage(
  accessToken: string,
  sessionId: string,
  data: ChatMessageCreateRequest,
): Promise<MessageCreateResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}/messages`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(data),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MessageCreateResponse;
}

// --- Upload API ---

export async function uploadFile(
  accessToken: string,
  file: File,
  projectId?: string,
): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (projectId) {
    formData.append("projectId", projectId);
  }

  const response = await fetch(`${getServerBaseUrl()}/api/uploads`, {
    method: "POST",
    headers: authHeaders(accessToken),
    body: formData,
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as UploadResponse;
}

export async function getAssetUrl(
  accessToken: string,
  assetId: string,
): Promise<AssetSignedUrlResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/uploads/${assetId}/url`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as AssetSignedUrlResponse;
}

export async function deleteAsset(
  accessToken: string,
  assetId: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/uploads/${assetId}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
}

// --- Canvas-Native Generation API ---

export type GenerateImageResponse = {
  url: string;
  prompt: string;
  mimeType: string;
  width: number;
  height: number;
};

export type ImageModelInfo = {
  id: string;
  displayName: string;
  description: string;
  provider: string;
  iconUrl?: string;
  creditCost?: number;
  accessible?: boolean;
  /** 不可用的真实原因：no_key / key_invalid / unreachable / plan（null = 可用） */
  reason?: string | null;
  /** 这个供应商的 key 去哪拿 */
  keyHint?: string;
  minTier?: string;
};

/** 渠道用途。图和视的模型名会撞，所以必须分开存。 */
export type EndpointKind = "image" | "video";

/** 鉴权方式 —— 决定 key 往哪个头里放、带什么前缀。 */
export type EndpointAuthStyle =
  | "bearer"
  | "token"
  | "key-pair"
  | "header"
  | "query";

/** 调用协议 —— 决定请求体长什么样、要不要轮询。 */
export type EndpointProtocol = "openai" | "openai-chat" | "replicate" | "raw";

export type UserApiEndpoint = {
  id: string;
  label: string;
  baseUrl: string;
  keyMasked: string;
  models: string[];
  kind: EndpointKind;
  authStyle: EndpointAuthStyle;
  authHeader: string;
  protocol: EndpointProtocol;
  extraHeaders: Record<string, string>;
  extraBody: Record<string, unknown>;
  createdAt: string;
};

export async function listUserApiEndpoints(
  accessToken: string,
): Promise<UserApiEndpoint[]> {
  const response = await fetch(`${getServerBaseUrl()}/api/user-api-endpoints`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  const body = (await response.json()) as { endpoints: UserApiEndpoint[] };
  return body.endpoints;
}

export async function createUserApiEndpoint(
  accessToken: string,
  payload: {
    label: string;
    baseUrl: string;
    apiKey: string;
    models: string[];
    kind?: EndpointKind;
    authStyle?: EndpointAuthStyle;
    authHeader?: string;
    protocol?: EndpointProtocol;
    extraHeaders?: Record<string, string>;
    extraBody?: Record<string, unknown>;
  },
): Promise<UserApiEndpoint | null> {
  const response = await fetch(`${getServerBaseUrl()}/api/user-api-endpoints`, {
    method: "POST",
    headers: {
      ...authHeaders(accessToken),
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return handleErrorResponse(response);
  const body = (await response.json()) as { endpoint: UserApiEndpoint | null };
  return body.endpoint;
}

export async function deleteUserApiEndpoint(
  accessToken: string,
  id: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/user-api-endpoints/${encodeURIComponent(id)}`,
    { method: "DELETE", headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function testUserApiEndpoint(
  accessToken: string,
  payload: { baseUrl?: string; apiKey?: string; id?: string },
): Promise<ApiConnectionTestResult> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/user-api-endpoints/test`,
    {
      method: "POST",
      headers: {
        ...authHeaders(accessToken),
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ApiConnectionTestResult;
}

export type ApiConnectionTestResult = {
  ok: boolean;
  reason: string;
  message: string;
  status?: number;
  modelCount?: number | null;
};

/**
 * 拿配置好的 base_url + key 打一次 /models，把「到底通不通」变成一次点击。
 * 没保存的新值也能先试 —— 用户改完地址先验证再保存，比存进去再排查省事。
 */
export async function testUserApiConnection(
  accessToken: string,
  payload: { kind?: "image" | "agent"; baseUrl?: string; apiKey?: string },
): Promise<ApiConnectionTestResult> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/user-api-config/test`,
    {
      method: "POST",
      headers: {
        ...authHeaders(accessToken),
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ApiConnectionTestResult;
}

export async function fetchImageModels(): Promise<{
  models: ImageModelInfo[];
  /** 这个部署真正默认用的模型（本地栈 = IMAGE_DEFAULT_MODEL）；客户端不该自己猜 */
  defaultModel?: string | null;
}> {
  const response = await fetch(`${getServerBaseUrl()}/api/image-models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch image models: ${response.status}`);
  }
  return (await response.json()) as {
    models: ImageModelInfo[];
    defaultModel?: string | null;
  };
}

export type VideoModelInfo = {
  id: string;
  displayName: string;
  description: string;
  provider: string;
  iconUrl?: string;
  creditCost?: number;
  accessible?: boolean;
  minTier?: string;
  capabilities?: {
    textToVideo: boolean;
    imageToVideo: boolean;
    videoToVideo: boolean;
    audio: boolean;
  };
  limits?: {
    maxDuration: number;
    allowedDurations?: number[];
    maxResolution: "480p" | "720p" | "1080p" | "2160p";
    maxInputImages: number;
  };
  pricing?: {
    currency: "CNY";
    billingUnit: "generated_second";
    providerPointsName: string;
    evidenceDate: string;
    rates: Array<{
      resolution: "720p" | "1080p";
      displayResolution: string;
      providerPointsPerSecond: number;
      cnyPerSecond: { min: number; max: number };
    }>;
  };
};

export async function fetchVideoModels(): Promise<{
  models: VideoModelInfo[];
}> {
  const response = await fetch(`${getServerBaseUrl()}/api/video-models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch video models: ${response.status}`);
  }
  return (await response.json()) as { models: VideoModelInfo[] };
}

/** 生图作业的默认上限：上游 30–40 秒出图，留足重试余量。 */
export const IMAGE_JOB_TIMEOUT_MS = 300_000;

export type ImageJobSubmitInput = {
  prompt: string;
  model?: string;
  aspectRatio?: string;
  quality?: string;
  /** 参考图（画布上选中的图片），data URL。服务端上限 3 张。 */
  inputImages?: string[];
  canvasId?: string;
  projectId?: string;
  /** 幂等键：同一意图重发时复用，服务端返回原作业，不重复扣费。 */
  clientOperationId?: string;
};

/**
 * 提交生图作业，立刻拿到 jobId。
 * 作业一旦落库，刷新页面也不会丢——这是「生成卡死还留个空壳」的根治办法：
 * 状态存在服务端，前端只是它的一个观察者。
 */
export async function submitImageJob(
  accessToken: string,
  input: ImageJobSubmitInput,
): Promise<string> {
  const quality =
    input.quality === "standard" ||
    input.quality === "hd" ||
    input.quality === "ultra"
      ? input.quality
      : undefined;
  const response = await fetch(
    `${getServerBaseUrl()}/api/jobs/image-generation`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({
        prompt: input.prompt,
        ...(input.model ? { model: input.model } : {}),
        ...(input.aspectRatio ? { aspect_ratio: input.aspectRatio } : {}),
        ...(quality ? { quality } : {}),
        ...(input.inputImages?.length
          ? { input_images: input.inputImages }
          : {}),
        ...(input.canvasId ? { canvas_id: input.canvasId } : {}),
        ...(input.projectId ? { project_id: input.projectId } : {}),
      }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  const body = (await response.json()) as { job: { id: string } };
  return body.job.id;
}

/** 从作业结果里取出生图返回值。执行器写的是 snake_case，前端要 camelCase。 */
export function imageResultFromJob(job: unknown): GenerateImageResponse {
  const result = ((job as { result?: Record<string, unknown> } | null)
    ?.result ?? {}) as Record<string, unknown>;
  const payload =
    (job as { payload?: Record<string, unknown> } | null)?.payload ?? {};
  return {
    url: String(result.signed_url ?? result.url ?? ""),
    prompt: String(payload.prompt ?? ""),
    mimeType: String(result.mime_type ?? "image/png"),
    width: Number(result.width ?? 1024) || 1024,
    height: Number(result.height ?? 1024) || 1024,
  };
}

/**
 * 轮询作业直到出结果。每秒回调一次已耗时，供 UI 显示「已等 N 秒」。
 * 超时只代表前端不再等，作业本身还在服务端跑——重新进画布能接着认领。
 */
export async function waitImageJob(
  accessToken: string,
  jobId: string,
  options?: {
    timeoutMs?: number;
    onElapsed?: (seconds: number) => void;
    shouldStop?: () => boolean;
  },
): Promise<GenerateImageResponse> {
  const timeoutMs = options?.timeoutMs ?? IMAGE_JOB_TIMEOUT_MS;
  const startedAt = Date.now();
  let lastReported = -1;
  for (;;) {
    if (options?.shouldStop?.()) {
      throw new Error("已取消");
    }
    const { job } = await fetchJob(accessToken, jobId);
    if (job.status === "succeeded") {
      return imageResultFromJob(job);
    }
    if (job.status === "failed" || job.status === "dead_letter") {
      throw new Error(job.error_message || "生成失败");
    }
    if (job.status === "canceled") {
      throw new Error("生成已取消");
    }
    const elapsedMs = Date.now() - startedAt;
    const secs = Math.floor(elapsedMs / 1000);
    if (secs !== lastReported) {
      lastReported = secs;
      options?.onElapsed?.(secs);
    }
    if (elapsedMs > timeoutMs) {
      throw new Error("生成超时，稍后重新进入画布可以继续等待");
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
}

export async function generateImageDirect(
  accessToken: string,
  prompt: string,
  options?: {
    model?: string;
    aspectRatio?: string;
    quality?: string;
    /** 参考图（画布上选中的图片）。服务端上限 3 张。 */
    inputImages?: string[];
    canvasId?: string;
    projectId?: string;
    onElapsed?: (seconds: number) => void;
  },
): Promise<GenerateImageResponse> {
  const jobId = await submitImageJob(accessToken, {
    prompt,
    ...(options?.model ? { model: options.model } : {}),
    ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
    ...(options?.quality ? { quality: options.quality } : {}),
    ...(options?.inputImages?.length
      ? { inputImages: options.inputImages }
      : {}),
    ...(options?.canvasId ? { canvasId: options.canvasId } : {}),
    ...(options?.projectId ? { projectId: options.projectId } : {}),
  });
  return waitImageJob(accessToken, jobId, {
    ...(options?.onElapsed ? { onElapsed: options.onElapsed } : {}),
  });
}

export type EditImageResponse = GenerateImageResponse;

/**
 * Circle-select inpaint / outpaint. `image` and `mask` are data URLs; the
 * mask's TRANSPARENT pixels mark the area to regenerate (client pads the
 * image for outpainting). Returns the uploaded result — caller places it
 * on the canvas.
 */
export async function editImageDirect(
  accessToken: string,
  input: {
    prompt: string;
    image: string;
    mask?: string;
    model?: string;
    quality?: string;
  },
): Promise<EditImageResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/agent/edit-image`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(input),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as EditImageResponse;
}

// --- Subject library (P1 主体库) ---

export type SubjectAsset = {
  id: string;
  name: string;
  category: string;
  asset_id: string;
  created_at: string;
  url: string | null;
};

export async function listSubjects(
  accessToken: string,
): Promise<{ subjects: SubjectAsset[] }> {
  const response = await fetch(`${getServerBaseUrl()}/api/subjects`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { subjects: SubjectAsset[] };
}

export async function createSubject(
  accessToken: string,
  input: { name: string; category?: string; imageDataUrl: string },
): Promise<{ subject: SubjectAsset }> {
  const response = await fetch(`${getServerBaseUrl()}/api/subjects`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(input),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { subject: SubjectAsset };
}

export type StoryboardShotRow = {
  shot: number;
  visual: string;
  dialogue: string;
  duration: number;
  imageUrl?: string;
};

export type StoryboardStatus = {
  id: string;
  status: "running" | "done" | "error";
  phase: string;
  shots: StoryboardShotRow[];
  videoUrl?: string;
  error?: string;
};

export async function startStoryboard(
  accessToken: string,
  script: string,
): Promise<{ jobId: string }> {
  const response = await fetch(`${getServerBaseUrl()}/api/storyboard/preview`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ script }),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { jobId: string };
}

export async function getStoryboard(
  accessToken: string,
  jobId: string,
): Promise<StoryboardStatus> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/storyboard/${jobId}`,
    {
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as StoryboardStatus;
}

export async function createDeck(
  accessToken: string,
  input: { name: string; html: string },
): Promise<{ url: string; assetId: string }> {
  const response = await fetch(`${getServerBaseUrl()}/api/decks`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(input),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { url: string; assetId: string };
}

export async function deleteSubject(
  accessToken: string,
  id: string,
): Promise<{ ok: boolean }> {
  const response = await fetch(`${getServerBaseUrl()}/api/subjects/${id}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { ok: boolean };
}

export type GenerateVideoResponse = {
  url: string;
  assetId: string;
  prompt: string;
  mimeType: string;
  width: number;
  height: number;
  durationSeconds: number;
};

export async function generateVideoDirect(
  accessToken: string,
  prompt: string,
  options?: {
    model?: string;
    duration?: number;
    resolution?: string;
    aspectRatio?: string;
    inputImages?: string[];
  },
): Promise<GenerateVideoResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/agent/generate-video`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({
        prompt,
        ...(options?.model ? { model: options.model } : {}),
        ...(options?.duration != null ? { duration: options.duration } : {}),
        ...(options?.resolution ? { resolution: options.resolution } : {}),
        ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
        ...(options?.inputImages?.length
          ? { inputImages: options.inputImages }
          : {}),
      }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as GenerateVideoResponse;
}

// --- Jobs API ---

export async function fetchJob(
  accessToken: string,
  jobId: string,
): Promise<JobResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/jobs/${jobId}`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

/**
 * 只重试「把已经生成好的图存下来」：不重新生成、不重建任务、不重新扣费。
 *
 * 用户点「重新生成」意味着再付一次钱去换同一张图；上游已经出图、只是没落盘时，
 * 这条路径能把那张图直接取回来。
 */
export async function recoverImageJobMedia(
  accessToken: string,
  jobId: string,
): Promise<{
  result: GenerateImageResponse;
  recovered: boolean;
  reason?: string;
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/jobs/${jobId}/recover-media`,
    { method: "POST", headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  const body = (await response.json()) as {
    job: unknown;
    recovered?: boolean;
    reason?: string;
  };
  return {
    result: imageResultFromJob(body.job),
    recovered: Boolean(body.recovered),
    ...(body.reason ? { reason: body.reason } : {}),
  };
}

// --- Skills API ---

export async function fetchSkills(
  accessToken: string,
): Promise<SkillListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillListResponse;
}

export async function fetchSkillDetail(
  accessToken: string,
  id: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function createSkill(
  accessToken: string,
  data: SkillCreateRequest,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export type SkillDraft = {
  name: string;
  description: string;
  category: SkillCategory;
  skillContent: string;
};

/**
 * Ask the server to distil a conversation into a skill draft. Costs one model call
 * (qwen3.8-flash by default) and returns the draft unsaved — the caller has to show
 * it to the user first.
 */
export async function distillSkillFromSession(
  accessToken: string,
  sessionId: string,
): Promise<{ draft: SkillDraft; model: string; turns: number }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/from-session`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ sessionId }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    draft: SkillDraft;
    model: string;
    turns: number;
  };
}

export async function updateSkill(
  accessToken: string,
  id: string,
  data: SkillUpdateRequest,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    method: "PUT",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

/** Star / unstar a skill. Returns the new state so callers don't have to guess. */
export async function setSkillFavorite(
  accessToken: string,
  skillId: string,
  favorited: boolean,
): Promise<{ favorited: boolean }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/${skillId}/favorite`,
    {
      method: favorited ? "POST" : "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { favorited: boolean };
}

export async function deleteSkill(
  accessToken: string,
  id: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchSkillFiles(
  accessToken: string,
  skillId: string,
): Promise<{
  files: Array<{
    id: string;
    filePath: string;
    content: string;
    mimeType: string;
    createdAt: string;
    updatedAt: string;
  }>;
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/${skillId}/files`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as any;
}

// --- Workspace Skills API ---

export async function fetchWorkspaceSkills(
  accessToken: string,
): Promise<WorkspaceSkillListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspaces/skills`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSkillListResponse;
}

export async function installSkill(
  accessToken: string,
  skillId: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspaces/skills`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ skillId }),
  });
  if (!response.ok) return handleErrorResponse(response);
}

export async function uninstallSkill(
  accessToken: string,
  skillId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workspaces/skills/${skillId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function toggleSkill(
  accessToken: string,
  skillId: string,
  enabled: boolean,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workspaces/skills/${skillId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ enabled }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Marketplace API ---

export async function searchMarketplace(
  accessToken: string,
  query: string,
  page = 1,
  limit = 20,
): Promise<MarketplaceSearchResponse> {
  const params = new URLSearchParams({
    q: query,
    page: String(page),
    limit: String(limit),
  });
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/search?${params}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MarketplaceSearchResponse;
}

export async function getMarketplaceDetail(
  accessToken: string,
  packageName: string,
): Promise<MarketplaceDetail> {
  const params = new URLSearchParams({ name: packageName });
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/detail?${params}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MarketplaceDetail;
}

export async function installMarketplaceSkill(
  accessToken: string,
  packageName: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/install`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ packageName }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function importSkillFromUrl(
  accessToken: string,
  url: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/import`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ url }),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

// ---------------------------------------------------------------------------
// BYO API config — per-user provider credentials (own endpoint + key + model)
// ---------------------------------------------------------------------------

export type UserApiConfig = {
  imageBaseUrl: string;
  imageModel: string;
  imageConfigured: boolean;
  agentBaseUrl: string;
  agentModel: string;
};

export async function fetchUserApiConfig(
  accessToken: string,
): Promise<UserApiConfig> {
  const response = await fetch(`${getServerBaseUrl()}/api/user-api-config`, {
    headers: authJsonHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as UserApiConfig;
}

export async function saveUserApiConfig(
  accessToken: string,
  body: {
    imageBaseUrl?: string;
    imageApiKey?: string;
    imageModel?: string;
    agentBaseUrl?: string;
    agentApiKey?: string;
    agentModel?: string;
  },
): Promise<{ ok: boolean }> {
  const response = await fetch(`${getServerBaseUrl()}/api/user-api-config`, {
    method: "PUT",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(body),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { ok: boolean };
}

/**
 * 分层 PSD 下载。响应头带着图层统计，所以这里把 counts 一起返回 ——
 * 用户点完要能知道"几个文字层、几个图片层、几个没进去"。
 */
export async function exportCanvasPsd(
  accessToken: string,
  canvasId: string,
  options: { compress?: boolean } = {},
): Promise<{
  blob: Blob;
  textLayers: number;
  imageLayers: number;
  shapeLayers: number;
  skipped: number;
  missingImages: number;
}> {
  const query = options.compress ? "?compress=1" : "";
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/export/psd${query}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  const numberHeader = (name: string) =>
    Number(response.headers.get(name) ?? 0) || 0;
  return {
    blob: await response.blob(),
    textLayers: numberHeader("x-text-layers"),
    imageLayers: numberHeader("x-image-layers"),
    shapeLayers: numberHeader("x-shape-layers"),
    skipped: numberHeader("x-skipped-elements"),
    missingImages: numberHeader("x-missing-images"),
  };
}

/** 整套 PSD：每张图一个独立 PSD，打包成 zip */
export async function exportCanvasPsdBatch(
  accessToken: string,
  canvasId: string,
  options: { compress?: boolean } = {},
): Promise<{ blob: Blob; fileCount: number; skipped: number }> {
  const query = options.compress ? "?compress=1" : "";
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/export/psd-batch${query}`,
    { method: "POST", headers: { authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) return handleErrorResponse(response);
  return {
    blob: await response.blob(),
    fileCount: Number(response.headers.get("x-file-count") ?? 0) || 0,
    skipped: Number(response.headers.get("x-skipped-elements") ?? 0) || 0,
  };
}

/**
 * 导出 PPTX：文字是真文本层，客户在 PowerPoint / WPS 里能自己改字。
 * 响应头带着各层计数，界面照实告诉用户「几个文字层、几个图、几个没进去」。
 */
export async function exportCanvasPptx(
  accessToken: string,
  canvasId: string,
): Promise<{
  blob: Blob;
  slides: number;
  textLayers: number;
  imageLayers: number;
  shapeLayers: number;
  skipped: Record<string, number>;
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/export/pptx`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  const numberHeader = (name: string) =>
    Number(response.headers.get(name) ?? 0) || 0;
  let skipped: Record<string, number> = {};
  try {
    skipped = JSON.parse(response.headers.get("x-skipped") ?? "{}");
  } catch {
    skipped = {};
  }
  return {
    blob: await response.blob(),
    slides: numberHeader("x-slide-count"),
    textLayers: numberHeader("x-text-layers"),
    imageLayers: numberHeader("x-image-layers"),
    shapeLayers: numberHeader("x-shape-layers"),
    skipped,
  };
}

/** 描摹：把画布上的一张位图转成 SVG（logo/字标用，照片会翻车） */
export async function traceCanvasElement(
  accessToken: string,
  canvasId: string,
  options: { elementId?: string; maxColors?: number; binary?: boolean } = {},
): Promise<{ svg: string; bytes: number; colors: number; paths: number }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/trace`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(options),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return {
    svg: await response.text(),
    bytes: Number(response.headers.get("x-trace-bytes") ?? 0) || 0,
    colors: Number(response.headers.get("x-trace-colors") ?? 0) || 0,
    paths: Number(response.headers.get("x-trace-paths") ?? 0) || 0,
  };
}

/**
 * 文字提取：把画布上的一张位图 OCR 成行，返回像素坐标，客户端自己换算落层。
 * 语言默认英文；中文要 chi_sim，首次会下载语言包（服务端缓存）。
 */
export type OcrLineResult = {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

export async function ocrCanvasElement(
  accessToken: string,
  canvasId: string,
  options: {
    elementId?: string;
    lang?: string;
    /** 默认 true：把原图上的字擦掉，底图和文字层才是同一份内容 */
    eraseText?: boolean;
  } = {},
): Promise<{
  lang: string;
  width: number;
  height: number;
  lines: OcrLineResult[];
  kept: number;
  /** 擦字后的底图（data URL）；没擦就没有这个字段 */
  cleanedImage?: string;
  eraseQuality?: "clean" | "rough";
  eraseSpread?: number;
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/ocr`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(options),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    lang: string;
    width: number;
    height: number;
    lines: OcrLineResult[];
    kept: number;
    cleanedImage?: string;
    eraseQuality?: "clean" | "rough";
    eraseSpread?: number;
  };
}

/** 预热 OCR 语言包：中文包 20MB 左右，等用户点按钮才开始下就太晚了 */
export async function warmOcrLanguage(
  accessToken: string,
  lang: string,
): Promise<{ lang: string; ready: boolean }> {
  const response = await fetch(`${getServerBaseUrl()}/api/ocr/warmup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ lang }),
  });
  if (!response.ok) return { lang, ready: false };
  return (await response.json()) as { lang: string; ready: boolean };
}

// ── 可画连接器 ────────────────────────────────────────────────────────────
export type CanvaDesignSummary = {
  id: string;
  title: string;
  thumbnailUrl?: string;
  updatedAt?: string;
};

export async function canvaStatus(
  accessToken: string,
): Promise<{ connected: boolean; expiresAt: string | null }> {
  const res = await fetch(
    `${getServerBaseUrl()}/api/integrations/canva/status`,
    {
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) return handleErrorResponse(res);
  return res.json();
}

export async function canvaConnect(
  accessToken: string,
  payload: { accessToken: string; refreshToken?: string; scope?: string },
): Promise<{ connected: boolean }> {
  const res = await fetch(
    `${getServerBaseUrl()}/api/integrations/canva/connect`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) return handleErrorResponse(res);
  return res.json();
}

export async function canvaDisconnect(
  accessToken: string,
): Promise<{ connected: boolean }> {
  const res = await fetch(
    `${getServerBaseUrl()}/api/integrations/canva/disconnect`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) return handleErrorResponse(res);
  return res.json();
}

export async function canvaDesigns(
  accessToken: string,
  query?: string,
): Promise<CanvaDesignSummary[]> {
  const suffix = query ? `?query=${encodeURIComponent(query)}` : "";
  const res = await fetch(
    `${getServerBaseUrl()}/api/integrations/canva/designs${suffix}`,
    {
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) return handleErrorResponse(res);
  const data = (await res.json()) as { designs: CanvaDesignSummary[] };
  return data.designs ?? [];
}

/** 可画设计 → 分层 PSD（下载字节） */
export async function canvaLayerDesign(
  accessToken: string,
  designId: string,
): Promise<{
  blob: Blob;
  layers: number;
  textLayers: number;
  imageLayers: number;
  shapeLayers: number;
}> {
  const res = await fetch(
    `${getServerBaseUrl()}/api/integrations/canva/layer`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ designId }),
    },
  );
  if (!res.ok) return handleErrorResponse(res);
  const read = (key: string) => Number(res.headers.get(key) ?? 0) || 0;
  return {
    blob: await res.blob(),
    layers: read("x-layer-count"),
    textLayers: read("x-text-layers"),
    imageLayers: read("x-image-layers"),
    shapeLayers: read("x-shape-layers"),
  };
}

/** 把画布导出的分层 PSD 推进可画，变成可编辑设计 */
export async function canvaPush(
  accessToken: string,
  payload: { canvasId: string; title?: string },
): Promise<{ designId: string | null; url: string | null; layers: number }> {
  const res = await fetch(`${getServerBaseUrl()}/api/integrations/canva/push`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return handleErrorResponse(res);
  return res.json();
}
