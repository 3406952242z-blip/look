import type {
  BackgroundJob,
  BackgroundJobStatus,
  BackgroundJobType,
  Json,
} from "@loomic/shared";

import type { PgmqClient } from "../../queue/pgmq-client.js";
import {
  WORKSPACE_ASSETS_BUCKET,
  signedWorkspaceAssetUrl,
} from "../storage/workspace-assets.js";
import type { AdminSupabaseClient } from "../../supabase/admin.js";
import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

// Queue name mapping
const QUEUE_MAP: Record<BackgroundJobType, string> = {
  image_generation: "image_generation_jobs",
  video_generation: "video_generation_jobs",
};

/** 幂等窗口：同一次用户操作的重发在这段时间内只会落一个作业。 */
const IDEMPOTENCY_WINDOW_MS = 15 * 60 * 1000;

export class JobServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "job_not_found"
    | "job_create_failed"
    | "job_query_failed"
    | "job_cancel_failed"
    | "job_recover_failed";

  constructor(
    code: JobServiceError["code"],
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.name = "JobServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type CreateJobInput = {
  workspaceId: string;
  projectId?: string;
  canvasId?: string;
  sessionId?: string;
  threadId?: string;
  jobType: BackgroundJobType;
  payload: Record<string, unknown>;
  /**
   * 幂等键（前端生成，一次用户操作一个值）。
   *
   * 没有它的时候，双击生成、断网重发、超时补发都会各建一个作业——用户付了三次钱
   * 拿到三张图，或者付了钱只看到一张。有了它，重发拿回同一个作业。
   * 用户明确要「再生成一张」时必须换新值，这是刻意留给前端的判断。
   */
  clientOperationId?: string;
};

export type JobService = {
  createJob(
    user: AuthenticatedUser,
    input: CreateJobInput,
  ): Promise<BackgroundJob>;
  /**
   * 和 createJob 一样，但会告诉调用方这次是不是「幂等重放」。
   *
   * 扣费必须靠这个布尔值判断，不能靠时间戳猜——双击间隔可能只有 200ms，
   * 任何「刚建的就算新建」的宽限期都会在这 200ms 里把重放当成新单，扣两次钱。
   */
  createOrReplayJob(
    user: AuthenticatedUser,
    input: CreateJobInput,
  ): Promise<{ job: BackgroundJob; replayed: boolean }>;
  getJob(user: AuthenticatedUser, jobId: string): Promise<BackgroundJob>;
  /**
   * 只重试「把已经生成好的图存下来」，不重新生成、不重新扣费。
   *
   * 上游出图了但上传存储失败时，钱已经花了、图还在上游 CDN 上，
   * 让用户点「重新生成」等于再付一次钱去换同一张图。这条路径专治这种冤枉钱：
   * 用当初记下的 recoverable 指针重传一次，最多 3 次、间隔至少 1 分钟。
   */
  recoverMedia(
    user: AuthenticatedUser,
    jobId: string,
  ): Promise<{ job: BackgroundJob; recovered: boolean; reason?: string }>;
  listJobs(
    user: AuthenticatedUser,
    filters?: { status?: BackgroundJobStatus; jobType?: BackgroundJobType },
  ): Promise<BackgroundJob[]>;
  cancelJob(user: AuthenticatedUser, jobId: string): Promise<BackgroundJob>;
  getJobAdmin(jobId: string): Promise<BackgroundJob>;

  // Admin-only methods (use admin client, no user auth)
  setCreditsInfo(
    jobId: string,
    creditsCost: number,
    transactionId: string,
  ): Promise<void>;
  markRunning(jobId: string): Promise<void>;
  markSucceeded(jobId: string, result: Record<string, unknown>): Promise<void>;
  markFailed(
    jobId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void>;
  markDeadLetter(
    jobId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void>;
  incrementAttempt(
    jobId: string,
  ): Promise<{ attempt_count: number; max_attempts: number }>;
};

export function createJobService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
  getAdminClient: () => AdminSupabaseClient;
  pgmq: PgmqClient;
}): JobService {
  function mapJobRow(row: Record<string, unknown>): BackgroundJob {
    return {
      id: row.id as string,
      workspace_id: row.workspace_id as string,
      project_id: (row.project_id as string) ?? null,
      canvas_id: (row.canvas_id as string) ?? null,
      session_id: (row.session_id as string) ?? null,
      thread_id: (row.thread_id as string) ?? null,
      queue_name: row.queue_name as string,
      job_type: row.job_type as BackgroundJob["job_type"],
      status: row.status as BackgroundJob["status"],
      payload: (row.payload as Record<string, unknown>) ?? {},
      result: (row.result as Record<string, unknown>) ?? null,
      error_code: (row.error_code as string) ?? null,
      error_message: (row.error_message as string) ?? null,
      attempt_count: row.attempt_count as number,
      max_attempts: row.max_attempts as number,
      created_by: row.created_by as string,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      started_at: (row.started_at as string) ?? null,
      completed_at: (row.completed_at as string) ?? null,
      failed_at: (row.failed_at as string) ?? null,
      canceled_at: (row.canceled_at as string) ?? null,
    };
  }

  const SELECT_COLS =
    "id, workspace_id, project_id, canvas_id, session_id, thread_id, queue_name, job_type, status, payload, result, error_code, error_message, attempt_count, max_attempts, created_by, created_at, updated_at, started_at, completed_at, failed_at, canceled_at";

  const createJobInternal = async (
    user: AuthenticatedUser,
    input: CreateJobInput,
  ): Promise<{ job: BackgroundJob; replayed: boolean }> => {
    {
      const client = options.createUserClient(user.accessToken);
      const queueName = QUEUE_MAP[input.jobType];

      // 幂等重放：同一个 client_operation_id 在窗口内已经建过作业，就直接把它交回去，
      // 不再插入、不再入队、也不再走一遍扣费。
      if (input.clientOperationId) {
        const since = new Date(
          Date.now() - IDEMPOTENCY_WINDOW_MS,
        ).toISOString();
        const { data: replay } = await (client as any)
          .from("background_jobs")
          .select(SELECT_COLS)
          .eq("created_by", user.id)
          .eq("job_type", input.jobType)
          .filter(
            "payload->>client_operation_id",
            "eq",
            input.clientOperationId,
          )
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (replay) {
          return {
            job: mapJobRow(replay as unknown as Record<string, unknown>),
            replayed: true,
          };
        }
      }

      const { data: job, error } = await client
        .from("background_jobs")
        .insert({
          workspace_id: input.workspaceId,
          project_id: input.projectId ?? null,
          canvas_id: input.canvasId ?? null,
          session_id: input.sessionId ?? null,
          thread_id: input.threadId ?? null,
          queue_name: queueName,
          job_type: input.jobType,
          payload: input.payload as Json,
          created_by: user.id,
        })
        .select(SELECT_COLS)
        .single();

      if (error || !job) {
        throw new JobServiceError(
          "job_create_failed",
          "Failed to create job record.",
          500,
        );
      }

      // Enqueue to pgmq — rollback on failure
      try {
        await options.pgmq.send(queueName, {
          job_id: job.id,
          job_type: input.jobType,
          workspace_id: input.workspaceId,
          ...(input.canvasId ? { canvas_id: input.canvasId } : {}),
          ...(input.sessionId ? { session_id: input.sessionId } : {}),
        });
      } catch (enqueueErr) {
        console.error("[job-service] pgmq.send failed:", enqueueErr);
        await client.from("background_jobs").delete().eq("id", job.id);
        throw new JobServiceError(
          "job_create_failed",
          "Failed to enqueue job.",
          500,
        );
      }

      return {
        job: mapJobRow(job as unknown as Record<string, unknown>),
        replayed: false,
      };
    }
  };

  return {
    async createJob(user, input) {
      const { job } = await createJobInternal(user, input);
      return job;
    },

    createOrReplayJob(user, input) {
      return createJobInternal(user, input);
    },

    async getJob(user, jobId) {
      const client = options.createUserClient(user.accessToken);
      const { data: job, error } = await client
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("id", jobId)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to query job.",
          500,
        );
      }
      if (!job) {
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      }
      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    async recoverMedia(user, jobId) {
      const admin = options.getAdminClient();
      const { data: row, error } = await admin
        .from("background_jobs")
        .select(
          "id, status, payload, result, error_code, created_by, workspace_id",
        )
        .eq("id", jobId)
        .maybeSingle();

      if (error || !row || row.created_by !== user.id) {
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      }

      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const result = (row.result ?? {}) as Record<string, unknown>;

      // 已经存好了：幂等返回，不报错也不重复上传
      if (result.asset_id) {
        const job = await this.getJob(user, jobId);
        return { job, recovered: false, reason: "already_saved" };
      }

      const recoverable = payload.recoverable as
        | {
            url?: string;
            mimeType?: string;
            width?: number;
            height?: number;
            objectPath?: string;
          }
        | undefined;

      if (!recoverable?.url || !recoverable.objectPath) {
        throw new JobServiceError(
          "job_recover_failed",
          "这个任务没有可找回的产物，只能重新生成。",
          409,
        );
      }

      const recoverCount = Number(payload.recover_count ?? 0);
      if (recoverCount >= 3) {
        throw new JobServiceError(
          "job_recover_failed",
          "已经重试取回 3 次，再试也不会成功，请重新生成。",
          429,
        );
      }
      const lastAt = payload.last_recover_at
        ? Date.parse(String(payload.last_recover_at))
        : 0;
      if (Date.now() - lastAt < 60_000) {
        throw new JobServiceError(
          "job_recover_failed",
          "两次取回之间至少要隔一分钟。",
          429,
        );
      }

      const download = await fetch(recoverable.url);
      if (!download.ok) {
        throw new JobServiceError(
          "job_recover_failed",
          "上游链接已经过期，这张图找不回来了，只能重新生成。",
          409,
        );
      }
      const buffer = Buffer.from(await download.arrayBuffer());
      const mimeType = recoverable.mimeType ?? "image/png";

      const upload = await admin.storage
        .from(WORKSPACE_ASSETS_BUCKET)
        .upload(recoverable.objectPath, buffer, {
          contentType: mimeType,
          upsert: true,
        });
      if (upload.error) {
        throw new JobServiceError(
          "job_recover_failed",
          `保存失败：${upload.error.message}`,
          502,
        );
      }

      // 资产行按 object_path 幂等：上次可能已经插过、只是签名 URL 没拿到
      const existing = await admin
        .from("asset_objects")
        .select("id")
        .eq("object_path", recoverable.objectPath)
        .maybeSingle();

      let assetId = (existing.data as { id: string } | null)?.id;
      if (!assetId) {
        const inserted = await admin
          .from("asset_objects")
          .insert({
            workspace_id: row.workspace_id ?? user.id,
            bucket: WORKSPACE_ASSETS_BUCKET,
            object_path: recoverable.objectPath,
            mime_type: mimeType,
            byte_size: buffer.length,
            name: `generated-${jobId.slice(0, 8)}.png`,
            source: "generated",
            tags: ["generated"],
            width: recoverable.width ?? null,
            height: recoverable.height ?? null,
            metadata: { jobId, recovered: true },
            created_by: user.id,
          })
          .select("id")
          .single();
        if (inserted.error || !inserted.data) {
          throw new JobServiceError(
            "job_recover_failed",
            `登记素材失败：${inserted.error?.message ?? "unknown"}`,
            502,
          );
        }
        assetId = (inserted.data as { id: string }).id;
      }

      const signedUrl = await signedWorkspaceAssetUrl(
        admin,
        recoverable.objectPath,
      );
      const nextPayload = {
        ...payload,
        recover_count: recoverCount + 1,
        last_recover_at: new Date().toISOString(),
      };
      const nextResult = {
        asset_id: assetId,
        signed_url: signedUrl,
        object_path: recoverable.objectPath,
        width: recoverable.width ?? null,
        height: recoverable.height ?? null,
        mime_type: mimeType,
      };

      const updated = await admin
        .from("background_jobs")
        .update({
          status: "succeeded",
          result: nextResult,
          error_code: null,
          error_message: null,
          completed_at: new Date().toISOString(),
          payload: nextPayload,
        })
        .eq("id", jobId)
        .select(SELECT_COLS)
        .single();

      if (updated.error || !updated.data) {
        throw new JobServiceError(
          "job_recover_failed",
          "图已经存好，但更新任务状态失败，请刷新看看。",
          502,
        );
      }

      return { job: updated.data as BackgroundJob, recovered: true };
    },

    async listJobs(user, filters) {
      const client = options.createUserClient(user.accessToken);
      let query = client
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("created_by", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      if (filters?.status) query = query.eq("status", filters.status);
      if (filters?.jobType) query = query.eq("job_type", filters.jobType);

      const { data: jobs, error } = await query;
      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to list jobs.",
          500,
        );
      }
      return (jobs ?? []).map((row) =>
        mapJobRow(row as unknown as Record<string, unknown>),
      );
    },

    async cancelJob(user, jobId) {
      const client = options.createUserClient(user.accessToken);
      const { data: job, error } = await client
        .from("background_jobs")
        .update({ status: "canceled", canceled_at: new Date().toISOString() })
        .eq("id", jobId)
        .in("status", ["queued", "running"])
        .select(SELECT_COLS)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_cancel_failed",
          "Failed to cancel job.",
          500,
        );
      }
      if (!job) {
        throw new JobServiceError(
          "job_not_found",
          "Job not found or already completed.",
          404,
        );
      }
      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    async getJobAdmin(jobId) {
      const admin = options.getAdminClient();
      const { data: job, error } = await admin
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("id", jobId)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to query job.",
          500,
        );
      }
      if (!job) {
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      }
      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    // --- Admin-only methods (admin client, bypasses RLS) ---

    async setCreditsInfo(jobId, creditsCost, transactionId) {
      const admin = options.getAdminClient();
      await admin
        .from("background_jobs")
        .update({
          credits_cost: creditsCost,
          credits_transaction_id: transactionId,
        })
        .eq("id", jobId);
    },

    async markRunning(jobId) {
      const admin = options.getAdminClient();
      await admin
        .from("background_jobs")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", jobId)
        .eq("status", "queued");
    },

    async markSucceeded(jobId, result) {
      const admin = options.getAdminClient();
      await admin
        .from("background_jobs")
        .update({
          status: "succeeded",
          result: result as Json,
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    },

    async markFailed(jobId, errorCode, errorMessage) {
      const admin = options.getAdminClient();
      await admin
        .from("background_jobs")
        .update({
          status: "failed",
          error_code: errorCode,
          error_message: errorMessage,
          failed_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    },

    async markDeadLetter(jobId, errorCode, errorMessage) {
      const admin = options.getAdminClient();
      await admin
        .from("background_jobs")
        .update({
          status: "dead_letter",
          error_code: errorCode,
          error_message: errorMessage,
          failed_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    },

    async incrementAttempt(jobId) {
      const admin = options.getAdminClient();
      // NOTE: increment_job_attempt may not be in generated Supabase types yet
      const { data, error } = await (admin as any).rpc(
        "increment_job_attempt",
        {
          p_job_id: jobId,
        },
      );

      if (error) {
        console.error(
          "[job-service] increment_job_attempt RPC failed:",
          error.message,
        );
        return { attempt_count: 1, max_attempts: 3 };
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (row && typeof row === "object") {
        return {
          attempt_count: (row as any).attempt_count as number,
          max_attempts: ((row as any).max_attempts as number) ?? 3,
        };
      }
      // Job not found — return safe defaults
      return { attempt_count: 1, max_attempts: 3 };
    },
  };
}
