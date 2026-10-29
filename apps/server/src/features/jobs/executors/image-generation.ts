import { generateImage } from "../../../generation/image-generation.js";
import { resolveImageProviderName } from "../../../generation/providers/registry.js";
import { applyWatermark } from "../../credits/watermark.js";
// @credits-system — Image generation executor: applies watermark for free-tier users
import { type ExecutorContext, registerExecutor } from "../job-executor.js";

import type { ImageQualityLevel, SubscriptionPlan } from "@loomic/shared";
import {
  WORKSPACE_ASSETS_BUCKET,
  signedWorkspaceAssetUrl,
} from "../../storage/workspace-assets.js";

registerExecutor(
  "image_generation",
  async (jobId, _rawPayload, ctx: ExecutorContext) => {
    const t0 = Date.now();

    // Read the full job row including payload from the database.
    // The PGMQ message only contains { job_id, job_type, workspace_id },
    // so we must fetch prompt/model/aspect_ratio from background_jobs.payload.
    const admin = ctx.getAdminClient();
    const { data: jobRow } = await admin
      .from("background_jobs")
      .select("created_by, workspace_id, canvas_id, session_id, payload")
      .eq("id", jobId)
      .single();

    if (!jobRow) throw new Error(`Job ${jobId} not found in database`);

    // Build log tag with traceability context: jobId + sessionId (if available)
    const sessionShort =
      (jobRow.session_id as string)?.slice(0, 8) ?? "no-session";
    const tag = `[image-job:${jobId.slice(0, 8)} session:${sessionShort}]`;
    const lap = (label: string) =>
      console.log(`${tag} ${label} +${Date.now() - t0}ms`);
    lap("db_fetch");

    const payload = (jobRow.payload ?? {}) as {
      prompt: string;
      model?: string;
      aspect_ratio?: string;
      title?: string;
      input_images?: string[];
      quality?: ImageQualityLevel;
    };

    if (!payload.prompt)
      throw new Error(`Job ${jobId} has no prompt in payload`);

    const createdBy: string | null = jobRow.created_by ?? null;
    const workspaceId: string = jobRow.workspace_id ?? jobId;

    // Resolve provider dynamically from model ID via registry
    const model = payload.model ?? "black-forest-labs/flux-kontext-pro";
    const providerName = resolveImageProviderName(model);

    // Renew VT every 60s (half of the 120s image queue VT) to prevent
    // the message from becoming visible while we are still processing.
    const IMAGE_VT_SECONDS = 120;
    const heartbeatTimer = setInterval(() => {
      ctx.renewVt(IMAGE_VT_SECONDS);
    }, 60_000);

    // Log input image format for debugging the data-URI-passthrough pipeline
    if (payload.input_images?.length) {
      const formats = payload.input_images.map((img) =>
        img.startsWith("data:") ? "data-uri" : "url",
      );
      console.log(
        `${tag} input_images formats: [${formats.join(", ")}] (${formats.length} total)`,
      );
    }

    try {
      // Generate image via the registered provider
      lap(`${providerName}_call_start`);
      let generated;
      try {
        generated = await generateImage(providerName, {
          prompt: payload.prompt,
          model,
          ...(payload.aspect_ratio !== undefined
            ? { aspectRatio: payload.aspect_ratio }
            : {}),
          ...(payload.input_images?.length
            ? { inputImages: payload.input_images }
            : {}),
          ...(payload.quality ? { quality: payload.quality } : {}),
        });
      } catch (genError) {
        const detail =
          genError instanceof Error ? genError.message : String(genError);
        // Content-policy rejections can never succeed on retry — mark them
        // non-retryable so the job dead-letters in seconds instead of burning
        // 3 attempts (~6 minutes) before giving up.
        const isSafety =
          /safety system|rejected by the safety|content policy/i.test(detail);
        const isClient4xx = /\b400\b|\b403\b|invalid_request/i.test(detail);
        const wrapped = new Error(
          isSafety
            ? `内容被安全策略拦截：这幅画面触发了平台安全规则（常见于真实角色名、品牌冲突或暴力场面），换一种原创/更含蓄的描述再试。Image generation failed for model ${model}: ${detail}`
            : `Image generation failed for model ${model}: ${detail}`,
        );
        (wrapped as Error & { code?: string }).code = isSafety
          ? "safety_filter"
          : isClient4xx
            ? "invalid_input"
            : ((genError as { code?: string })?.code ?? "executor_error");
        throw wrapped;
      }
      lap(`${providerName}_call_done`);

      // Download the generated image from the provider CDN
      const response = await fetch(generated.url);
      if (!response.ok) {
        throw new Error(
          `Failed to download generated image from ${model}: ${response.status} ${response.statusText}`,
        );
      }
      const arrayBuffer = await response.arrayBuffer();
      let buffer: Buffer = Buffer.from(arrayBuffer);
      lap("image_download_done");

      // Apply watermark for free-plan users
      if (workspaceId) {
        try {
          const { data: sub } = await admin
            .from("subscriptions")
            .select("plan")
            .eq("workspace_id", workspaceId)
            .maybeSingle();

          const plan: SubscriptionPlan =
            (sub?.plan as SubscriptionPlan) ?? "free";
          if (plan === "free") {
            buffer = await applyWatermark(
              buffer,
              generated.mimeType ?? "image/png",
            );
            lap("watermark_applied");
          }
        } catch (wmErr) {
          // Non-fatal: log and continue without watermark rather than failing the job
          console.warn(`${tag} Watermark failed, continuing without:`, wmErr);
        }
      }

      // Upload to the private per-workspace bucket; the URL is signed below.
      const timestamp = Date.now();
      const objectPath = `${workspaceId}/generated/${timestamp}-${jobId}.png`;

      const { error: uploadError } = await admin.storage
        .from(WORKSPACE_ASSETS_BUCKET)
        .upload(objectPath, buffer, {
          contentType: generated.mimeType ?? "image/png",
          upsert: false,
        });

      if (uploadError) {
        throw new Error(`Storage upload failed: ${uploadError.message}`);
      }
      lap("storage_upload_done");

      // Insert asset_objects record — only include created_by if we have a valid user UUID
      const { data: assetRow, error: assetError } = await admin
        .from("asset_objects")
        .insert({
          workspace_id: workspaceId,
          bucket: WORKSPACE_ASSETS_BUCKET,
          object_path: objectPath,
          mime_type: generated.mimeType ?? "image/png",
          byte_size: buffer.length,
          name: `generated-${jobId.slice(0, 8)}.png`,
          source: "generated",
          tags: ["generated"],
          width: generated.width,
          height: generated.height,
          metadata: { jobId, model },
          ...(createdBy ? { created_by: createdBy } : {}),
        })
        .select("id")
        .single();

      if (assetError || !assetRow) {
        throw new Error(
          `Failed to create asset record: ${assetError?.message ?? "unknown error"}`,
        );
      }

      lap("asset_record_done");

      // Signed URL for the result consumer (bucket is private).
      const signedUrl = await signedWorkspaceAssetUrl(admin, objectPath);

      lap("total");
      return {
        asset_id: (assetRow as { id: string }).id,
        signed_url: signedUrl,
        object_path: objectPath,
        width: generated.width,
        height: generated.height,
        mime_type: generated.mimeType ?? "image/png",
      };
    } finally {
      clearInterval(heartbeatTimer);
    }
  },
);
