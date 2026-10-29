import { randomUUID } from "node:crypto";

import { generateImage } from "../../generation/image-generation.js";
import {
  firstAvailableImageModelId,
  resolveImageProviderName,
} from "../../generation/providers/registry.js";
import type { AuthenticatedUser, UserSupabaseClient } from "../../supabase/user.js";

/**
 * Recurring design commissions.
 *
 * A commission is one prompt on a cadence. It is deliberately not an agent run: the
 * output is one image, produced by the same provider path the rest of the app uses,
 * written to workspace storage and recorded on the row. That keeps the failure mode
 * inspectable — if a run fails, why it failed is a column, not a log line someone has
 * to go find.
 */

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

export type CommissionRow = {
  id: string;
  workspace_id: string;
  created_by: string;
  name: string;
  prompt: string;
  aspect_ratio: string;
  cadence: CommissionCadence;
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

export function nextRunFrom(cadence: CommissionCadence, from = new Date()): string {
  const next = new Date(from);
  next.setUTCDate(next.getUTCDate() + (cadence === "daily" ? 1 : 7));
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

export type RunResult = { imageUrl: string; commission: Commission };

export async function executeCommission(
  client: UserSupabaseClient,
  commission: Commission,
): Promise<RunResult> {
  const modelId = firstAvailableImageModelId();
  if (!modelId) throw new CommissionError("no_image_model", "没有可用的生图模型。", 503);

  const palette = await brandKitPalette(client, commission.brandKitId);
  const prompt = `${commission.prompt}${palette}`;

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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (client as any)
      .from("design_commissions")
      .update({ last_error: message.slice(0, 500), last_run_at: new Date().toISOString() })
      .eq("id", commission.id);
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
    const base64 = imageUrl.slice(imageUrl.indexOf(",") + 1);
    buffer = Buffer.from(base64, "base64");
  } else {
    const download = await fetch(imageUrl);
    if (!download.ok) {
      throw new CommissionError("commission_download_failed", `取图失败：HTTP ${download.status}`, 502);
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
  const storedUrl = client.storage.from(BUCKET).getPublicUrl(objectPath).data.publicUrl;

  const now = new Date();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any)
    .from("design_commissions")
    .update({
      last_run_at: now.toISOString(),
      last_image_url: storedUrl,
      last_error: null,
      run_count: commission.runCount + 1,
      next_run_at: nextRunFrom(commission.cadence, now),
      updated_at: now.toISOString(),
    })
    .eq("id", commission.id)
    .select("*")
    .single();

  if (error || !data) {
    throw new CommissionError("commission_update_failed", "生成成功但保存记录失败。", 500);
  }
  return { imageUrl: storedUrl, commission: mapRow(data as CommissionRow) };
}

export function createCommissionService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
}) {
  return {
    async list(user: AuthenticatedUser): Promise<Commission[]> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new CommissionError("commission_query_failed", "读取委托失败。", 500);
      return (data as CommissionRow[]).map(mapRow);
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
          brand_kit_id: input.brandKitId ?? null,
          next_run_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (error) throw new CommissionError("commission_create_failed", error.message, 500);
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
      },
    ): Promise<Commission> {
      const client = options.createUserClient(user.accessToken);
      const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.prompt !== undefined) update.prompt = patch.prompt;
      if (patch.cadence !== undefined) {
        update.cadence = patch.cadence;
        update.next_run_at = nextRunFrom(patch.cadence);
      }
      if (patch.aspectRatio !== undefined) update.aspect_ratio = patch.aspectRatio;
      if (patch.enabled !== undefined) update.enabled = patch.enabled;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .update(update)
        .eq("id", id)
        .select("*")
        .single();
      if (error || !data) throw new CommissionError("commission_update_failed", "更新委托失败。", 500);
      return mapRow(data as CommissionRow);
    },

    async remove(user: AuthenticatedUser, id: string): Promise<void> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (client as any).from("design_commissions").delete().eq("id", id);
      if (error) throw new CommissionError("commission_delete_failed", "删除委托失败。", 500);
    },

    async runNow(user: AuthenticatedUser, id: string): Promise<RunResult> {
      const client = options.createUserClient(user.accessToken);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (client as any)
        .from("design_commissions")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error || !data) throw new CommissionError("commission_not_found", "委托不存在。", 404);
      return executeCommission(client, mapRow(data as CommissionRow));
    },
  };
}

export type CommissionService = ReturnType<typeof createCommissionService>;