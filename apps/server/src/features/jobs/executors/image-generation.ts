import { generateImage } from "../../../generation/image-generation.js";
import {
  getDefaultImageModelId,
  resolveImageProviderName,
} from "../../../generation/providers/registry.js";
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

    // Resolve provider dynamically from model ID via registry。
    // 默认模型必须问部署自己（IMAGE_DEFAULT_MODEL / 第一个可用模型），不能写死云模型：
    // 本地栈只注册了千问图像模型，写死 flux 会让作业直接 failed。
    const model = payload.model ?? getDefaultImageModelId();
    if (!model) throw new Error("No image model is configured on this server.");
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

      // 不加水印。
      //
      // 之前免费工作区会在右下角烙一行 "Made with Loomic"：用户拿到的图是成品素材，
      // 一行水印让它在交付场景里直接不可用（而且品牌词还是错的 —— 产品叫 Look）。
      // 产品决定：生图一律干净输出。若将来确实要做品牌标记，见 credits/watermark.ts，
      // 那里的文案已改为 "Look"。

      // Upload to the private per-workspace bucket; the URL is signed below.
      const timestamp = Date.now();
      const objectPath = `${workspaceId}/generated/${timestamp}-${jobId}.png`;

      // 先把「图在哪」写进任务里，再去存。
      //
      // 选这个顺序是有代价意识的：上传可能失败（网络、配额、bucket 权限），
      // 一旦失败，钱已经付给上游、图也已经生成好了，只差最后一步落盘。
      // 没有这条指针，用户唯一的选择就是「重新生成」——再付一次钱换同一张图。
      // 有了它，后端可以只重传、不重新生成，也就能拒绝重复扣费。
      await admin
        .from("background_jobs")
        .update({
          payload: {
            ...payload,
            recoverable: {
              url: generated.url,
              mimeType: generated.mimeType ?? "image/png",
              width: generated.width,
              height: generated.height,
              objectPath,
            },
          },
        })
        .eq("id", jobId);

      let savedAssetId: string | null = null;

      try {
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
        const assetRowData = await admin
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
        const assetRow = assetRowData.data;
        const assetError = assetRowData.error;

        if (assetError || !assetRow) {
          throw new Error(
            `Failed to create asset record: ${assetError?.message ?? "unknown error"}`,
          );
        }

        lap("asset_record_done");
        savedAssetId = (assetRow as { id: string }).id;
      } catch (saveError) {
        // 标记成「保存失败」而不是普通失败：前端据此显示「重新获取结果」，
        // 走 /recover-media 只重传、不重新生成、不重新扣费。
        const wrapped = new Error(
          `产物保存失败（图已生成，可重试取回）：${
            saveError instanceof Error ? saveError.message : String(saveError)
          }`,
        );
        (wrapped as Error & { code?: string }).code = "save_failed";
        throw wrapped;
      }

      // Signed URL for the result consumer (bucket is private).
      const signedUrl = await signedWorkspaceAssetUrl(admin, objectPath);

      lap("total");
      return {
        asset_id: savedAssetId as string,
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
