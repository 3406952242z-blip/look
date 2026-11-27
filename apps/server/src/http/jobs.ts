import type { Database } from "@loomic/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
// @credits-system — Job creation routes with credit balance checks and tier enforcement
import type { FastifyInstance, FastifyReply } from "fastify";

import type {
  BackgroundJobStatus,
  BackgroundJobType,
  ImageQualityLevel,
} from "@loomic/shared";
import {
  applicationErrorResponseSchema,
  createImageJobRequestSchema,
  createVideoJobRequestSchema,
  getPlanConfig,
  jobListResponseSchema,
  jobResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import {
  type CreditService,
  CreditServiceError,
} from "../features/credits/credit-service.js";
import {
  type TierGuard,
  TierGuardError,
} from "../features/credits/tier-guard.js";
import {
  type JobService,
  JobServiceError,
} from "../features/jobs/job-service.js";
import type { RequestAuthenticator } from "../supabase/user.js";

export async function registerJobRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    /** 用户态客户端：用来在 RLS 下确认 canvas/project 真的属于这个工作区 */
    createUserClient?: (accessToken: string) => SupabaseClient<Database>;
    creditService?: CreditService;
    jobService: JobService;
    tierGuard?: TierGuard;
    viewerService: ViewerService;
  },
) {
  /**
   * 任务行只校验 created_by，worker 又用 service_role 按 job.canvas_id 把产物写进画布。
   * 所以只要不校验归属，用户 A 就能把图写进用户 B 的画布。这里用用户态客户端查询：
   * RLS 会把别人的行过滤掉，查不到就按不存在处理。
   */
  const assertTargetAccess = async (
    accessToken: string | undefined,
    target: {
      canvasId?: string | null | undefined;
      projectId?: string | null | undefined;
    },
  ): Promise<boolean> => {
    if (!options.createUserClient || !accessToken) return true; // 未配置时保持旧行为
    const client = options.createUserClient(accessToken);
    if (target.canvasId) {
      const { data, error } = await client
        .from("canvases")
        .select("id")
        .eq("id", target.canvasId)
        .maybeSingle();
      if (error || !data) return false;
    }
    if (target.projectId) {
      const { data, error } = await client
        .from("projects")
        .select("id")
        .eq("id", target.projectId)
        .maybeSingle();
      if (error || !data) return false;
    }
    return true;
  };
  // POST /api/jobs/image-generation — create image generation job
  app.post("/api/jobs/image-generation", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const payload = createImageJobRequestSchema.parse(request.body);
      const allowedTarget = await assertTargetAccess(user.accessToken, {
        canvasId: payload.canvas_id,
        projectId: payload.project_id,
      });
      if (!allowedTarget) {
        return reply.code(404).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "not_found",
              message: "Canvas or project not found.",
            },
          }),
        );
      }
      const viewer = await options.viewerService.ensureViewer(user);

      // Credit checks (skip if credit system not configured)
      const model = payload.model ?? "black-forest-labs/flux-kontext-pro";
      let creditsCost = 0;
      let quality: ImageQualityLevel = payload.quality ?? "hd";

      if (options.creditService && options.tierGuard) {
        const sub = await options.creditService.getSubscription(
          viewer.workspace.id,
        );
        const planConfig = getPlanConfig(sub.plan);
        quality = payload.quality ?? planConfig.maxResolution;
        options.tierGuard.checkModelAccess(sub.plan, model);
        options.tierGuard.checkResolution(sub.plan, quality);
        await options.tierGuard.checkConcurrency(viewer.workspace.id, sub.plan);
        creditsCost = options.tierGuard.calculateCreditCost(
          model,
          "image_generation",
          { quality },
        );
      }

      const { job, replayed } = await options.jobService.createOrReplayJob(
        user,
        {
          workspaceId: viewer.workspace.id,
          ...(payload.project_id !== undefined
            ? { projectId: payload.project_id }
            : {}),
          ...(payload.canvas_id !== undefined
            ? { canvasId: payload.canvas_id }
            : {}),
          ...(payload.session_id !== undefined
            ? { sessionId: payload.session_id }
            : {}),
          ...(payload.thread_id !== undefined
            ? { threadId: payload.thread_id }
            : {}),
          jobType: "image_generation",
          ...(payload.client_operation_id
            ? { clientOperationId: payload.client_operation_id }
            : {}),
          payload: {
            prompt: payload.prompt,
            ...(payload.client_operation_id
              ? { client_operation_id: payload.client_operation_id }
              : {}),
            ...(payload.model !== undefined ? { model: payload.model } : {}),
            ...(payload.aspect_ratio !== undefined
              ? { aspect_ratio: payload.aspect_ratio }
              : {}),
            ...(payload.input_images?.length
              ? { input_images: payload.input_images }
              : {}),
            quality,
          },
        },
      );

      // Deduct credits after job creation (we need the job ID for tracking)
      if (options.creditService && creditsCost > 0 && !replayed) {
        try {
          const txId = await options.creditService.deductCredits(
            viewer.workspace.id,
            user.id,
            creditsCost,
            job.id,
            `Image generation: ${model}`,
          );
          await options.jobService.setCreditsInfo(job.id, creditsCost, txId);
        } catch (deductError) {
          // Deduction failed — cancel the job and re-throw
          await options.jobService.cancelJob(user, job.id).catch(() => {});
          throw deductError;
        }
      }

      return reply.code(201).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      if (isZodError(error)) {
        return reply
          .code(400)
          .send({ issues: error.issues, message: "Invalid request body" });
      }
      return sendJobError(error, reply, "job_create_failed");
    }
  });

  // POST /api/jobs/video-generation — create video generation job
  app.post("/api/jobs/video-generation", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const payload = createVideoJobRequestSchema.parse(request.body);
      const allowedVideoTarget = await assertTargetAccess(user.accessToken, {
        canvasId: payload.canvas_id,
        projectId: payload.project_id,
      });
      if (!allowedVideoTarget) {
        return reply.code(404).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "not_found",
              message: "Canvas or project not found.",
            },
          }),
        );
      }
      const viewer = await options.viewerService.ensureViewer(user);

      // Credit checks (skip if credit system not configured)
      const model = payload.model ?? "wan-video/wan-2.6";
      let creditsCost = 0;

      if (options.creditService && options.tierGuard) {
        const sub = await options.creditService.getSubscription(
          viewer.workspace.id,
        );
        options.tierGuard.checkModelAccess(sub.plan, model);
        await options.tierGuard.checkConcurrency(viewer.workspace.id, sub.plan);
        creditsCost = options.tierGuard.calculateCreditCost(
          model,
          "video_generation",
          payload.duration != null ? { duration: payload.duration } : {},
        );
      }

      const { job, replayed } = await options.jobService.createOrReplayJob(
        user,
        {
          workspaceId: viewer.workspace.id,
          ...(payload.project_id !== undefined
            ? { projectId: payload.project_id }
            : {}),
          ...(payload.canvas_id !== undefined
            ? { canvasId: payload.canvas_id }
            : {}),
          ...(payload.session_id !== undefined
            ? { sessionId: payload.session_id }
            : {}),
          ...(payload.thread_id !== undefined
            ? { threadId: payload.thread_id }
            : {}),
          jobType: "video_generation",
          ...(payload.client_operation_id
            ? { clientOperationId: payload.client_operation_id }
            : {}),
          payload: {
            prompt: payload.prompt,
            ...(payload.client_operation_id
              ? { client_operation_id: payload.client_operation_id }
              : {}),
            ...(payload.model !== undefined ? { model: payload.model } : {}),
            ...(payload.duration !== undefined
              ? { duration: payload.duration }
              : {}),
            ...(payload.resolution !== undefined
              ? { resolution: payload.resolution }
              : {}),
            ...(payload.aspect_ratio !== undefined
              ? { aspect_ratio: payload.aspect_ratio }
              : {}),
            ...(payload.input_images !== undefined
              ? { input_images: payload.input_images }
              : {}),
            ...(payload.input_video !== undefined
              ? { input_video: payload.input_video }
              : {}),
            ...(payload.enable_audio !== undefined
              ? { enable_audio: payload.enable_audio }
              : {}),
          },
        },
      );

      // Deduct credits after job creation
      if (options.creditService && creditsCost > 0 && !replayed) {
        try {
          const txId = await options.creditService.deductCredits(
            viewer.workspace.id,
            user.id,
            creditsCost,
            job.id,
            `Video generation: ${model}`,
          );
          await options.jobService.setCreditsInfo(job.id, creditsCost, txId);
        } catch (deductError) {
          await options.jobService.cancelJob(user, job.id).catch(() => {});
          throw deductError;
        }
      }

      return reply.code(201).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      if (isZodError(error)) {
        return reply
          .code(400)
          .send({ issues: error.issues, message: "Invalid request body" });
      }
      return sendJobError(error, reply, "job_create_failed");
    }
  });

  // GET /api/jobs/:jobId — get job status
  app.get("/api/jobs/:jobId", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { jobId } = request.params as { jobId: string };
      const job = await options.jobService.getJob(user, jobId);

      return reply.code(200).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      return sendJobError(error, reply, "job_query_failed");
    }
  });

  // POST /api/jobs/:jobId/recover-media — 只重试「把已生成的图存下来」
  //
  // 和「重新生成」是两件事：这条路径不调用图像模型、不建新单、不扣费，
  // 只是拿当初记下的 recoverable 指针把图重新上传一次。
  // 上游链接过期就老实说找不回来了，让用户自己决定要不要重新生成。
  app.post("/api/jobs/:jobId/recover-media", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { jobId } = request.params as { jobId: string };
      const { job, recovered, reason } = await options.jobService.recoverMedia(
        user,
        jobId,
      );

      return reply
        .code(200)
        .send({ job: jobResponseSchema.parse({ job }).job, recovered, reason });
    } catch (error) {
      return sendJobError(error, reply, "job_recover_failed");
    }
  });

  // GET /api/jobs — list jobs
  app.get("/api/jobs", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const query = request.query as { status?: string; job_type?: string };
      const filters: {
        status?: BackgroundJobStatus;
        jobType?: BackgroundJobType;
      } = {};
      if (query.status) filters.status = query.status as BackgroundJobStatus;
      if (query.job_type) filters.jobType = query.job_type as BackgroundJobType;
      const jobs = await options.jobService.listJobs(user, filters);

      return reply.code(200).send(jobListResponseSchema.parse({ jobs }));
    } catch (error) {
      return sendJobError(error, reply, "job_query_failed");
    }
  });

  // POST /api/jobs/:jobId/cancel — cancel job
  app.post("/api/jobs/:jobId/cancel", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { jobId } = request.params as { jobId: string };
      const job = await options.jobService.cancelJob(user, jobId);

      return reply.code(200).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      return sendJobError(error, reply, "job_cancel_failed");
    }
  });
}

function sendUnauthenticated(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

type JobErrorFallbackCode =
  | "job_not_found"
  | "job_create_failed"
  | "job_query_failed"
  | "job_cancel_failed"
  | "job_recover_failed";

function sendJobError(
  error: unknown,
  reply: FastifyReply,
  fallbackCode: JobErrorFallbackCode,
) {
  if (error instanceof JobServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  if (error instanceof TierGuardError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  if (error instanceof CreditServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  return reply.code(500).send(
    applicationErrorResponseSchema.parse({
      error: {
        code: fallbackCode,
        message: "An unexpected error occurred.",
      },
    }),
  );
}

function isZodError(
  error: unknown,
): error is { issues: unknown[]; name: string } {
  return (
    error instanceof Error &&
    error.name === "ZodError" &&
    "issues" in error &&
    Array.isArray(error.issues)
  );
}
