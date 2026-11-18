import { randomUUID } from "node:crypto";
import { getImageCreditCost } from "@loomic/shared";

import { insertImageElement } from "../canvas/canvas-element-writer.js";

import { generateImage } from "../../generation/image-generation.js";
import {
  getDefaultImageModelId,
  resolveImageProviderName,
} from "../../generation/providers/registry.js";
import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

/**
 * Recurring design commissions.
 *
 * A commission is one prompt on a cadence. It is deliberately not an agent run: the
 * output is one image, produced by the same provider path the rest of the app uses,
 * written to workspace storage and recorded on the row. That keeps the failure mode
 * inspectable — if a run fails, why it failed is a column, not a log line someone has
 * to go find.
 */

export type CommissionCadence = "once" | "daily" | "weekly" | "monthly";

export type Commission = {
  id: string;
  workspaceId: string;
  createdBy: string;
  name: string;
  prompt: string;
  aspectRatio: string;
  cadence: CommissionCadence;
  /** 'once' means the row disables itself after a successful run. */
  mode: "recurring" | "once";
  projectId: string | null;
  brandKitId: string | null;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastImageUrl: string | null;
  lastError: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
  /** 最近一次运行（含试跑），用于卡片显示产物；试跑不写 lastImageUrl。 */
  lastRun?: {
    status: string;
    imageUrl: string | null;
    createdAt: string;
    durationMs: number | null;
  } | null;
};

export type CommissionRow = {
  id: string;
  workspace_id: string;
  created_by: string;
  name: string;
  prompt: string;
  aspect_ratio: string;
  cadence: CommissionCadence;
  mode: "recurring" | "once";
  project_id: string | null;
  brand_kit_id: string | null;
  enabled: boolean;
  next_run_at: string;
  last_run_at: string | null;
  last_image_url: string | null;
  last_error: string | null;
  run_count: number;
  created_at: string;
  updated_at: string;
};

/** 委托图签名有效期：一年，URL 会持久化进委托记录。 */
const COMMISSION_URL_TTL_SECONDS = 60 * 60 * 24 * 365;

const BUCKET = "project-assets";

export class CommissionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

export function mapRow(row: CommissionRow): Commission {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    createdBy: row.created_by,
    name: row.name,
    prompt: row.prompt,
    aspectRatio: row.aspect_ratio,
    cadence: row.cadence,
    mode: row.mode ?? (row.cadence === "once" ? "once" : "recurring"),
    projectId: row.project_id ?? null,
    brandKitId: row.brand_kit_id,
    enabled: row.enabled,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastImageUrl: row.last_image_url,
    lastError: row.last_error,
    runCount: row.run_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function nextRunFrom(
  cadence: CommissionCadence,
  from = new Date(),
): string {
  const next = new Date(from);
  if (cadence === "daily") next.setUTCDate(next.getUTCDate() + 1);
  else if (cadence === "monthly") next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + 7);
  return next.toISOString();
}

/** Brand kit colours are the one thing a commission should inherit for consistency. */
async function brandKitPalette(
  client: UserSupabaseClient,
  brandKitId: string | null,
): Promise<string> {
  if (!brandKitId) return "";
  // Colours live in brand_kit_assets as asset_type='color', with the hex in text_content.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (client as any)
    .from("brand_kit_assets")
    .select("text_content")
    .eq("kit_id", brandKitId)
    .eq("asset_type", "color")
    .order("sort_order", { ascending: true })
    .limit(6);
  const hexes = (data ?? [])
    .map((row: { text_content: string | null }) => row.text_content)
    .filter((hex: string | null): hex is string => Boolean(hex));
  return hexes.length > 0 ? `\n配色限定为这些颜色：${hexes.join(", ")}。` : "";
}

export type RunResult = {
  imageUrl: string;
  commission: Commission;
  canvasId?: string;
  elementId?: string;
  durationMs: number;
  /** Set when the image was produced but could not be filed where it was asked to go. */
  placementWarning?: string;
};

// insertImageElement reads back from project-assets — upload there, not elsewhere.
const CANVAS_BUCKET = BUCKET;

/**
 * Files a finished image into the project's most recent canvas.
 *
 * Deliberately best-effort: a commission that produced a good image should not be
 * reported as failed because the project had no canvas to put it in. The reason is
 * returned and recorded instead.
 */
async function fileIntoProject(
  client: UserSupabaseClient,
  commission: Commission,
  bytes: Buffer,
): Promise<{ canvasId?: string; elementId?: string; warning?: string }> {
  if (!commission.projectId) return {};

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyClient = client as any;
  const { data: canvas } = await anyClient
    .from("canvases")
    .select("id")
    .eq("project_id", commission.projectId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const canvasId = (canvas as { id?: string } | null)?.id;
  if (!canvasId) {
    return { warning: "该项目还没有画布，图片只保存在委托记录里。" };
  }

  // Every segment is a uuid: the bucket policy matches that shape, and a literal
  // label like "commissions-canvas" is rejected with an empty error message.
  const objectPath = `${commission.workspaceId}/${canvasId}/${randomUUID()}.png`;
  const upload = await client.storage
    .from(CANVAS_BUCKET)
    .upload(objectPath, bytes, { contentType: "image/png", upsert: false });
  if (upload.error) {
    return { canvasId, warning: `写入画布失败：${upload.error.message}` };
  }

  try {
    const inserted = await insertImageElement(client, {
      canvasId,
      objectPath,
      width: 1024,
      height: 1024,
      mimeType: "image/png",
      title: commission.name,
      provenance: {
        model: getDefaultImageModelId() ?? "unknown",
        prompt: commission.prompt.slice(0, 600),
        source: `commission:${commission.id}`,
      },
    });
    return { canvasId, elementId: inserted.elementId };
  } catch (error) {
    return {
      canvasId,
      warning:
        error instanceof Error
          ? `画布插入失败：${error.message}`
          : "画布插入失败",
    };
  }
}

async function recordRun(
  client: UserSupabaseClient,
  commissionId: string,
  run: {
    status: "ok" | "failed" | "test";
    imageUrl?: string;
    canvasId?: string;
    elementId?: string;
    error?: string;
    durationMs: number;
    creditsSpent?: number;
    model?: string;
  },
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (client as any).from("commission_runs").insert({
    commission_id: commissionId,
    status: run.status,
    image_url: run.imageUrl ?? null,
    canvas_id: run.canvasId ?? null,
    element_id: run.elementId ?? null,
    error: run.error ?? null,
    duration_ms: Math.round(run.durationMs),
    credits_spent: run.creditsSpent ?? 0,
    model: run.model ?? null,
  });
}

/**
 * Produces one image for a commission.
 *
 * `dryRun` generates and audits but changes nothing: no run_count, no next_run_at, and
 * the run is recorded as a test. That is what makes it safe to press before creating a
 * schedule.
 */
export async function executeCommission(
  client: UserSupabaseClient,
  commission: Commission,
  options: { dryRun?: boolean; credits?: CommissionCredits } = {},
): Promise<RunResult> {
  const dryRun = options.dryRun === true;
  const startedAt = Date.now();
  const modelId = getDefaultImageModelId();
  if (!modelId)
    throw new CommissionError("no_image_model", "没有可用的生图模型。", 503);

  const palette = await brandKitPalette(client, commission.brandKitId);
  const prompt = `${commission.prompt}${palette}`;

  // 先算钱、再看余额：余额不够就不打 provider —— 否则上游已经花了钱，
  // 我们这边却扣不出来，等于自己垫款。
  const creditCost = getImageCreditCost(modelId, "hd");
  if (!dryRun && options.credits && creditCost > 0) {
    const balance = await options.credits
      .getBalance(commission.workspaceId)
      .catch(() => null);
    if (balance && balance.balance < creditCost) {
      const message = `积分不足：这次需要 ${creditCost}，当前 ${balance.balance}。已跳过本次运行。`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any)
        .from("design_commissions")
        .update({
          last_error: message.slice(0, 500),
          last_run_at: new Date().toISOString(),
        })
        .eq("id", commission.id);
      await recordRun(client, commission.id, {
        status: "failed",
        error: message,
        durationMs: Date.now() - startedAt,
      });
      throw new CommissionError("insufficient_credits", message, 402);
    }
  }

  let imageUrl: string;
  try {
    const result = await generateImage(resolveImageProviderName(modelId), {
      model: modelId,
      prompt,
      aspectRatio: commission.aspectRatio,
    });
    imageUrl = result.url;
  } catch (error) {
    const message = error instanceof Error ? error.message : "生成失败";
    if (!dryRun) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any)
        .from("design_commissions")
        .update({
          last_error: message.slice(0, 500),
          last_run_at: new Date().toISOString(),
        })
        .eq("id", commission.id);
      await recordRun(client, commission.id, {
        status: "failed",
        error: message.slice(0, 500),
        durationMs: Date.now() - startedAt,
      });
    }
    throw new CommissionError("commission_run_failed", message, 502);
  }

  // Persist a copy: providers hand back either a short-lived URL or a data URL, and a
  // commission's history has to outlive both.
  //
  // The first path segment must be the workspace id — the storage policy resolves it
  // with is_workspace_member(). Using the user id here made every upload fail and the
  // fallback quietly wrote a multi-megabyte data URL into a text column.
  const objectPath = `${commission.workspaceId}/${commission.id}/${randomUUID()}.png`;
  let buffer: Buffer;
  if (imageUrl.startsWith("data:")) {
    buffer = Buffer.from(imageUrl.slice(imageUrl.indexOf(",") + 1), "base64");
  } else {
    const download = await fetch(imageUrl);
    if (!download.ok) {
      throw new CommissionError(
        "commission_download_failed",
        `取图失败：HTTP ${download.status}`,
        502,
      );
    }
    buffer = Buffer.from(await download.arrayBuffer());
  }

  const upload = await client.storage
    .from(BUCKET)
    .upload(objectPath, buffer, { contentType: "image/png", upsert: false });
  if (upload.error) {
    // Fail loudly: no data-URL fallback, that is how a 3 MB blob ends up in a row.
    throw new CommissionError(
      "commission_store_failed",
      `图片保存失败：${upload.error.message}`,
      500,
    );
  }
  // 桶已私有化，必须签名（这个 URL 会存进委托记录）。
  // 签不出来就是存储层故障，直接失败，不要往库里写空链接。
  const { data: signed, error: signError } = await client.storage
    .from(BUCKET)
    .createSignedUrl(objectPath, COMMISSION_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    throw new CommissionError(
      "commission_store_failed",
      `图片签名失败：${signError?.message ?? "no url"}`,
      500,
    );
  }
  const storedUrl = signed.signedUrl;

  const filed = await fileIntoProject(client, commission, buffer);

  // 出图成功才扣。失败路径在前面已经抛错，不会走到这里，所以不需要补偿退款。
  let creditsSpent = 0;
  // 试运行不扣费：注释写着「changes nothing」，扣费就会变成悄悄扣钱。
  if (!dryRun && options.credits && creditCost > 0) {
    try {
      await options.credits.deductCredits(
        commission.workspaceId,
        commission.createdBy,
        creditCost,
        commission.id,
        `委托运行：${commission.name}`,
      );
      creditsSpent = creditCost;
    } catch (err) {
      // 扣费失败不影响已产出的图，但必须留痕：这是账目缺口，不是用户问题
      console.warn(`[commissions] 扣费失败 commission=${commission.id}:`, err);
    }
  }
  const durationMs = Date.now() - startedAt;

  if (dryRun) {
    await recordRun(client, commission.id, {
      status: "test",
      creditsSpent,
      model: modelId,
      imageUrl: storedUrl,
      ...(filed.canvasId ? { canvasId: filed.canvasId } : {}),
      ...(filed.elementId ? { elementId: filed.elementId } : {}),
      durationMs,
    });
    return {
      imageUrl: storedUrl,
      commission,
      ...(filed.canvasId ? { canvasId: filed.canvasId } : {}),
      ...(filed.elementId ? { elementId: filed.elementId } : {}),
      durationMs,
      ...(filed.warning ? { placementWarning: filed.warning } : {}),
    };
  }

  const now = new Date();
  const finished = commission.cadence === "once";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any)
    .from("design_commissions")
    .update({
      last_run_at: now.toISOString(),
      last_image_url: storedUrl,
      last_error: null,
      run_count: commission.runCount + 1,
      next_run_at: nextRunFrom(commission.cadence, now),
      // A one-off that succeeded has nothing left to do.
      ...(finished ? { enabled: false } : {}),
      updated_at: now.toISOString(),
    })
    .eq("id", commission.id)
    .select("*")
    .single();

  if (error || !data) {
    throw new CommissionError(
      "commission_update_failed",
      "生成成功但保存记录失败。",
      500,
    );
  }

  await recordRun(client, commission.id, {
    status: "ok",
    creditsSpent,
    model: modelId,
    imageUrl: storedUrl,
    ...(filed.canvasId ? { canvasId: filed.canvasId } : {}),
    ...(filed.elementId ? { elementId: filed.elementId } : {}),
    durationMs,
  });

  return {
    imageUrl: storedUrl,
    commission: mapRow(data as CommissionRow),
    ...(filed.canvasId ? { canvasId: filed.canvasId } : {}),
    ...(filed.elementId ? { elementId: filed.elementId } : {}),
    durationMs,
    ...(filed.warning ? { placementWarning: filed.warning } : {}),
  };
}

export type CommissionCredits = {
  getBalance(workspaceId: string): Promise<{ balance: number }>;
  deductCredits(
    workspaceId: string,
    userId: string,
    amount: number,
    jobId?: string,
    description?: string,
  ): Promise<string>;
};

export function createCommissionService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
  /**
   * 积分服务。委托以前直接打 provider、不记账 —— 工作区的额度悄悄流失，
   * 而且"这个委托一个月花了多少"没有答案。现在每次出图都走同一个扣费入口。
   * 不给这个依赖（单测、dryRun）时就不扣，行为可预期。
   */
  credits?: CommissionCredits;
}) {
  return {
    async list(user: AuthenticatedUser): Promise<Commission[]> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .select("*")
        .order("created_at", { ascending: false });
      if (error)
        throw new CommissionError(
          "commission_query_failed",
          "读取委托失败。",
          500,
        );
      const rows = data as CommissionRow[];
      // 试跑不写 last_image_url（它「不改变任何状态」），所以卡片上会一直显示
      // 「还没有产出」，可记录里明明有图。这里把最近一次运行单独带出来，
      // 让卡片能显示产物并标清是试跑还是正式跑。
      const latestRun = new Map<
        string,
        {
          status: string;
          imageUrl: string | null;
          createdAt: string;
          durationMs: number | null;
        }
      >();
      if (rows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: runs } = await (client as any)
          .from("commission_runs")
          .select("commission_id, status, image_url, created_at, duration_ms")
          .in(
            "commission_id",
            rows.map((row) => row.id),
          )
          .order("created_at", { ascending: false });
        for (const run of (runs ?? []) as {
          commission_id: string;
          status: string;
          image_url: string | null;
          created_at: string;
          duration_ms: number | null;
        }[]) {
          if (latestRun.has(run.commission_id)) continue;
          latestRun.set(run.commission_id, {
            status: run.status,
            imageUrl: run.image_url,
            createdAt: run.created_at,
            durationMs: run.duration_ms,
          });
        }
      }
      return rows.map((row) => ({
        ...mapRow(row),
        lastRun: latestRun.get(row.id) ?? null,
      }));
    },

    async create(
      user: AuthenticatedUser,
      input: {
        workspaceId: string;
        name: string;
        prompt: string;
        aspectRatio?: string | undefined;
        cadence: CommissionCadence;
        brandKitId?: string | null | undefined;
        projectId?: string | null | undefined;
      },
    ): Promise<Commission> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .insert({
          workspace_id: input.workspaceId,
          created_by: user.id,
          name: input.name,
          prompt: input.prompt,
          aspect_ratio: input.aspectRatio ?? "1:1",
          cadence: input.cadence,
          mode: input.cadence === "once" ? "once" : "recurring",
          brand_kit_id: input.brandKitId ?? null,
          project_id: input.projectId ?? null,
          next_run_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (error)
        throw new CommissionError(
          "commission_create_failed",
          error.message,
          500,
        );
      return mapRow(data as CommissionRow);
    },

    async update(
      user: AuthenticatedUser,
      id: string,
      patch: {
        name?: string | undefined;
        prompt?: string | undefined;
        cadence?: CommissionCadence | undefined;
        aspectRatio?: string | undefined;
        enabled?: boolean | undefined;
        projectId?: string | null | undefined;
      },
    ): Promise<Commission> {
      const client = options.createUserClient(user.accessToken);
      const update: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.prompt !== undefined) update.prompt = patch.prompt;
      if (patch.cadence !== undefined) {
        update.cadence = patch.cadence;
        update.mode = patch.cadence === "once" ? "once" : "recurring";
        update.next_run_at = nextRunFrom(patch.cadence);
      }
      if (patch.aspectRatio !== undefined)
        update.aspect_ratio = patch.aspectRatio;
      if (patch.enabled !== undefined) update.enabled = patch.enabled;
      if (patch.projectId !== undefined) update.project_id = patch.projectId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .update(update)
        .eq("id", id)
        .select("*")
        .single();
      if (error || !data)
        throw new CommissionError(
          "commission_update_failed",
          "更新委托失败。",
          500,
        );
      return mapRow(data as CommissionRow);
    },

    async remove(user: AuthenticatedUser, id: string): Promise<void> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (client as any)
        .from("design_commissions")
        .delete()
        .eq("id", id);
      if (error)
        throw new CommissionError(
          "commission_delete_failed",
          "删除委托失败。",
          500,
        );
    },

    /** Generates once without touching the schedule — the "试运行" button. */
    async testRun(user: AuthenticatedUser, id: string): Promise<RunResult> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error || !data)
        throw new CommissionError("commission_not_found", "委托不存在。", 404);
      return executeCommission(client, mapRow(data as CommissionRow), {
        dryRun: true,
        ...(options.credits ? { credits: options.credits } : {}),
      });
    },

    async runs(
      user: AuthenticatedUser,
      id: string,
    ): Promise<
      {
        id: string;
        status: "ok" | "failed" | "test";
        imageUrl: string | null;
        canvasId: string | null;
        error: string | null;
        durationMs: number | null;
        /** 这一跑实际扣了多少积分；试跑与免费模型是 0。 */
        creditsSpent: number;
        model: string | null;
        createdAt: string;
      }[]
    > {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("commission_runs")
        .select(
          "id, status, image_url, canvas_id, error, duration_ms, credits_spent, model, created_at",
        )
        .eq("commission_id", id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error)
        throw new CommissionError(
          "commission_runs_failed",
          "读取执行记录失败。",
          500,
        );
      return (
        (data ?? []) as {
          id: string;
          status: "ok" | "failed" | "test";
          image_url: string | null;
          canvas_id: string | null;
          error: string | null;
          duration_ms: number | null;
          credits_spent: number | null;
          model: string | null;
          created_at: string;
        }[]
      ).map((row) => ({
        id: row.id,
        status: row.status,
        imageUrl: row.image_url,
        canvasId: row.canvas_id,
        error: row.error,
        durationMs: row.duration_ms,
        creditsSpent: row.credits_spent ?? 0,
        model: row.model,
        createdAt: row.created_at,
      }));
    },

    async runNow(user: AuthenticatedUser, id: string): Promise<RunResult> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error || !data)
        throw new CommissionError("commission_not_found", "委托不存在。", 404);
      return executeCommission(client, mapRow(data as CommissionRow), {
        ...(options.credits ? { credits: options.credits } : {}),
      });
    },
  };
}

export type CommissionService = ReturnType<typeof createCommissionService>;
