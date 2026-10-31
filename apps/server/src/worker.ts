// @credits-system — Worker process: handles job failure refunds (credit refund on generation error)
import { bootstrap } from "global-agent";

// Enable HTTP proxy for all outbound requests if GLOBAL_AGENT_HTTP_PROXY is set
bootstrap();

// Native fetch() proxy — needed for @google/generative-ai SDK
if (process.env.GLOBAL_AGENT_HTTP_PROXY) {
  const { ProxyAgent, setGlobalDispatcher } = await import("undici");
  setGlobalDispatcher(new ProxyAgent(process.env.GLOBAL_AGENT_HTTP_PROXY));
}

import { randomUUID } from "node:crypto";
import { loadServerEnv } from "./config/env.js";
import { reapStaleRuns } from "./features/agent-runs/stale-run-reaper.js";
import {
  bucketFromSignedUrl,
  insertImageElement,
} from "./features/canvas/canvas-element-writer.js";
import { runDueCommissions } from "./features/commissions/commission-scheduler.js";
import {
  type CreditService,
  createCreditService,
} from "./features/credits/credit-service.js";
import { createUnlimitedCreditService } from "./features/credits/self-use.js";
import {
  type ExecutorContext,
  getExecutor,
} from "./features/jobs/job-executor.js";
import { createJobService } from "./features/jobs/job-service.js";
import { WORKSPACE_ASSETS_BUCKET } from "./features/storage/workspace-assets.js";
import { type PgmqMessage, createPgmqClient } from "./queue/pgmq-client.js";
import { createAdminSupabaseClient } from "./supabase/admin.js";
import { createUserSupabaseClientFactory } from "./supabase/user.js";

// Import executors to trigger registration via side effects
import "./features/jobs/executors/image-generation.js";
import "./features/jobs/executors/video-generation.js";

import type { BackgroundJobType } from "@loomic/shared";

// Register all image/video providers via shared helper (keeps parity with app.ts)
import { registerAllProviders } from "./generation/providers/register-all.js";

// 代码执行由 LocalShellBackend 的内置 execute 工具直接处理，不走 PGMQ。
const QUEUES = ["image_generation_jobs", "video_generation_jobs"] as const;

const QUEUE_TO_TYPE: Record<string, BackgroundJobType> = {
  image_generation_jobs: "image_generation",
  video_generation_jobs: "video_generation",
};

const VT_BY_QUEUE: Record<string, number> = {
  image_generation_jobs: 120,
  video_generation_jobs: 300,
};

async function main() {
  const env = loadServerEnv();

  if (!env.supabaseDbUrl) {
    console.error("SUPABASE_DB_URL is required for worker process.");
    process.exit(1);
  }

  // Register all generation providers (shared with app.ts)
  registerAllProviders(env);

  const pgmq = createPgmqClient(env.supabaseDbUrl);
  const createUserClient = createUserSupabaseClientFactory(env);

  let adminClient: ReturnType<typeof createAdminSupabaseClient> | undefined;
  const getAdminClient = () => {
    adminClient ??= createAdminSupabaseClient(env);
    return adminClient;
  };

  const jobService = createJobService({
    createUserClient,
    getAdminClient,
    pgmq,
  });
  const creditService = env.unlimitedCredits
    ? createUnlimitedCreditService()
    : createCreditService({ getAdminClient });

  // Base context — per-message fields (queue, msgId, renewVt) are added in processMessage
  const baseCtx = {
    jobService,
    pgmq,
    getAdminClient,
    env,
  };

  const CONCURRENCY_BY_QUEUE: Record<string, number> = {
    image_generation_jobs: env.workerImageConcurrency ?? 3,
    video_generation_jobs: env.workerVideoConcurrency ?? 2,
  };

  const inFlightByQueue = new Map<string, Set<Promise<void>>>(
    QUEUES.map((q) => [q, new Set()]),
  );

  // Server-side long poll: wait up to N seconds inside Postgres for messages,
  // checking every 500ms. This replaces the old client-side sleep(2000) + read()
  // pattern that generated ~340K idle queries per monitoring period.
  const pollTimeoutSeconds = Math.max(
    1,
    Math.floor((env.workerPollIntervalMs ?? 5000) / 1000),
  );
  const workerId = env.workerId ?? randomUUID().slice(0, 8);
  const tag = `[worker:${workerId}]`;

  // Recurring commissions ride the worker: one timer, no extra process. Whatever is
  // due goes out every two minutes; nothing due means one cheap read.
  const COMMISSION_TICK_MS = 2 * 60 * 1000;
  const commissionTimer = setInterval(() => {
    runDueCommissions(
      getAdminClient,
      (message) => console.log(`${tag} ${message}`),
      creditService,
    ).catch((error) =>
      console.log(`${tag} commission tick crashed: ${String(error)}`),
    );
  }, COMMISSION_TICK_MS);
  commissionTimer.unref?.();

  // 僵尸 run 回收：启动时先收一遍（进程重启会留下 running），之后每 2 分钟一次。
  // 只改「永远不可能完成」的行，不动正常流程。
  const RUN_REAP_TICK_MS = 2 * 60 * 1000;
  const reap = () =>
    reapStaleRuns({ getAdminClient }).catch((error) =>
      console.log(`${tag} stale run reaper crashed: ${String(error)}`),
    );
  void reap();
  const runReaperTimer = setInterval(() => void reap(), RUN_REAP_TICK_MS);
  runReaperTimer.unref?.();

  let running = true;
  let shuttingDown = false;

  // Graceful shutdown — wait for in-flight jobs then exit
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const totalInFlight = [...inFlightByQueue.values()].reduce(
      (n, s) => n + s.size,
      0,
    );
    console.log(
      `${tag} Shutting down, waiting for ${totalInFlight} in-flight jobs...`,
    );
    running = false;
    const allTasks = [...inFlightByQueue.values()].flatMap((s) => [...s]);
    if (allTasks.length > 0) {
      await Promise.allSettled(allTasks);
    }
    await pgmq.shutdown();
    console.log(`${tag} Shutdown complete.`);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  const concurrencyDesc = QUEUES.map(
    (q) => `${q}=${CONCURRENCY_BY_QUEUE[q] ?? 1}`,
  ).join(", ");
  console.log(
    `${tag} Started. concurrency={${concurrencyDesc}}, longPollTimeout=${pollTimeoutSeconds}s`,
  );

  while (running) {
    for (const queue of QUEUES) {
      try {
        const inFlight = inFlightByQueue.get(queue)!;
        const cap = CONCURRENCY_BY_QUEUE[queue] ?? 1;
        const available = cap - inFlight.size;
        if (available <= 0) continue;

        const vt = VT_BY_QUEUE[queue] ?? 120;
        const messages = await pgmq.readWithPoll(
          queue,
          vt,
          available,
          pollTimeoutSeconds,
          500,
        );

        for (const msg of messages) {
          const ctx: ExecutorContext = {
            ...baseCtx,
            queue,
            msgId: msg.msg_id,
            renewVt: async (vtSeconds: number) => {
              try {
                await pgmq.setVt(queue, msg.msg_id, vtSeconds);
              } catch (e) {
                console.warn(`[renewVt] failed for msg ${msg.msg_id}:`, e);
              }
            },
          };
          // 必须挂 catch：Node 22 默认 --unhandled-rejections=throw，
          // 任何一次 REST/RPC 抖动穿透 processMessage 都会让整个 worker 进程退出，
          // 同一进程里其它在跑的任务（已扣费、provider 已发起）全部中断并被重投。
          const task = processMessage(queue, msg, ctx, creditService, tag)
            .catch((error) => {
              console.error(
                `${tag} Job ${msg.msg_id} crashed outside its own try:`,
                error,
              );
            })
            .finally(() => inFlight.delete(task));
          inFlight.add(task);
        }
      } catch (err) {
        console.error(`${tag} Error polling ${queue}:`, err);
      }
    }
  }
}

async function processMessage(
  queue: string,
  msg: PgmqMessage,
  ctx: ExecutorContext,
  creditService: CreditService,
  tag: string,
) {
  const jobId = msg.message.job_id as string;
  const jobType =
    (msg.message.job_type as BackgroundJobType) ?? QUEUE_TO_TYPE[queue];

  if (!jobId || !jobType) {
    console.error(`${tag} Invalid message in ${queue}:`, msg.message);
    await ctx.pgmq.archive(queue, msg.msg_id);
    return;
  }

  // Extract traceability context from PGMQ message (if present)
  const sessionShort =
    typeof msg.message.session_id === "string"
      ? msg.message.session_id.slice(0, 8)
      : undefined;
  const startTime = Date.now();
  console.log(
    `${tag} Processing job ${jobId} (${jobType})${sessionShort ? ` session:${sessionShort}` : ""}`,
  );

  const executor = getExecutor(jobType);
  if (!executor) {
    console.error(`${tag} No executor for job type: ${jobType}`);
    await ctx.jobService.markFailed(
      jobId,
      "no_executor",
      `No executor registered for ${jobType}`,
    );
    await ctx.pgmq.archive(queue, msg.msg_id);
    return;
  }

  // Increment attempt count
  const { attempt_count, max_attempts } =
    await ctx.jobService.incrementAttempt(jobId);

  // Mark running
  await ctx.jobService.markRunning(jobId);

  try {
    const result = await executor(
      jobId,
      msg.message as Record<string, unknown>,
      ctx,
    );
    await ctx.jobService.markSucceeded(jobId, result);
    // 任务成功不等于用户能看到图。
    //
    // agent 侧是同步轮询的：worker 晚了一分钟，agent 就超时报错结束，之后再没人把结果
    // 写进画布——用户看到"已完成"和一张空画布。这里由 worker 兜底落图，让产物与谁在等
    // 无关；按 object_path 去重，agent 已经写过的不会重复插入。
    if (jobType === "image_generation") {
      await settleImageOnCanvas(jobId, result, ctx, tag);
    }
    console.log(`${tag} Job ${jobId} succeeded +${Date.now() - startTime}ms`);
    // 删消息放在执行成功之后单独处理：以前它和 executor 在同一个 try 里，
    // 一次 deleteMsg 连接超时会被当成「任务失败」，把已成功并已落图的 job 改写成
    // dead_letter 再退款——用户既拿到图又拿回钱，账和监控全被污染。
    try {
      await ctx.pgmq.deleteMsg(queue, msg.msg_id);
    } catch (deleteError) {
      console.warn(
        `${tag} Job ${jobId} succeeded but message delete failed (VT will re-deliver):`,
        deleteError,
      );
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorCode = (err as { code?: string })?.code ?? "executor_error";

    // Non-retryable errors: retrying with the same input will always fail.
    // Dead-letter immediately so the caller (agent polling) gets fast feedback.
    const NON_RETRYABLE_CODES = new Set([
      "invalid_input",
      "model_not_found",
      "provider_not_found",
      "safety_filter",
    ]);
    const shouldDeadLetter =
      attempt_count >= max_attempts || NON_RETRYABLE_CODES.has(errorCode);

    if (shouldDeadLetter) {
      await ctx.jobService.markDeadLetter(jobId, errorCode, errorMessage);
      await ctx.pgmq.archive(queue, msg.msg_id);

      // Auto-refund credits for dead-lettered jobs
      await refundDeadLetteredJob(jobId, ctx, creditService, tag);

      console.error(
        `${tag} Job ${jobId} dead-lettered after ${attempt_count} attempts +${Date.now() - startTime}ms: ${errorMessage}`,
      );
    } else {
      await ctx.jobService.markFailed(jobId, errorCode, errorMessage);
      // Message will re-appear after VT expires for retry
      console.warn(
        `${tag} Job ${jobId} failed (attempt ${attempt_count}/${max_attempts}) +${Date.now() - startTime}ms: ${errorMessage}`,
      );
    }
  }
}

/**
 * 把已完成图片任务落进画布（幂等）。
 *
 * 谁在等都不重要：agent 侧同步轮询超时后不会再来取结果，产物就永远停在 Storage 里。
 * 这里按 object_path 去重，agent 已经插入过的不会重复；没插入过的补上。
 */
async function settleImageOnCanvas(
  jobId: string,
  result: unknown,
  ctx: ExecutorContext,
  tag: string,
): Promise<void> {
  try {
    const payload = (result ?? {}) as Record<string, unknown>;
    const objectPath =
      typeof payload.object_path === "string" ? payload.object_path : null;
    if (!objectPath) return;

    const job = (await ctx.jobService.getJobAdmin(jobId)) as {
      canvas_id?: string | null;
    } | null;
    const canvasId = job?.canvas_id ?? null;
    if (!canvasId) return;

    const admin = ctx.getAdminClient();
    const { data } = await admin
      .from("canvases")
      .select("content")
      .eq("id", canvasId)
      .single();
    const content = data?.content as { elements?: unknown[] } | null;
    const elements = (content?.elements ?? []) as unknown[];
    if (JSON.stringify(elements).includes(objectPath)) return;

    await insertImageElement(
      admin as unknown as Parameters<typeof insertImageElement>[0],
      {
        canvasId,
        bucket:
          bucketFromSignedUrl(
            typeof payload.signed_url === "string"
              ? payload.signed_url
              : undefined,
          ) ?? WORKSPACE_ASSETS_BUCKET,
        objectPath,
        width: Number(payload.width ?? 1024),
        height: Number(payload.height ?? 1024),
        mimeType:
          typeof payload.mime_type === "string"
            ? payload.mime_type
            : "image/png",
        ...(typeof payload.prompt === "string"
          ? { title: payload.prompt.slice(0, 80) }
          : {}),
      },
    );
    console.log(`${tag} Job ${jobId} 结果已落到画布 ${canvasId}`);
  } catch (err) {
    console.warn(
      `${tag} Job ${jobId} 落图失败:`,
      err instanceof Error ? err.message : err,
    );
  }
}

async function refundDeadLetteredJob(
  jobId: string,
  ctx: ExecutorContext,
  creditService: CreditService,
  tag: string,
) {
  try {
    const admin = ctx.getAdminClient();
    const { data: jobRow } = await admin
      .from("background_jobs")
      .select("credits_cost, workspace_id, created_by, status")
      .eq("id", jobId)
      .single();

    if (!jobRow) return;
    // 只有真的进了死信才退款：一次 deleteMsg 超时曾经把"已成功"的任务也走到这里，
    // 结果是用户既拿到图又拿回钱。
    if (jobRow.status !== "dead_letter") {
      console.warn(
        `${tag} Skip refund for job ${jobId}: status is ${jobRow.status}, not dead_letter`,
      );
      return;
    }

    const creditsCost = jobRow.credits_cost ?? 0;
    const workspaceId = jobRow.workspace_id;
    const createdBy = jobRow.created_by;

    if (creditsCost <= 0 || !workspaceId || !createdBy) return;

    const txId = await creditService.refundCredits(
      workspaceId,
      createdBy,
      creditsCost,
      jobId,
      "Auto-refund: job failed",
    );
    console.log(
      `${tag} Refunded ${creditsCost} credits for job ${jobId} (tx: ${txId})`,
    );
  } catch (refundErr) {
    // credit_transactions 上 (job_id, transaction_type) 已唯一化：
    // 重复投递会撞 23505，说明这笔已经退过，属于正常情况而不是故障。
    if ((refundErr as { code?: string })?.code === "23505") {
      console.log(`${tag} Job ${jobId} already refunded — skipping`);
      return;
    }
    // Log but don't crash the worker — the job is already dead-lettered
    console.error(
      `${tag} Failed to refund credits for job ${jobId}:`,
      refundErr,
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error("[worker] Fatal error:", err);
  process.exit(1);
});
