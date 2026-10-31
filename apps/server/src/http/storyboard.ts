import { execFile } from "node:child_process";
// P2 动态分镜：脚本 → LLM 拆分镜表 → 逐镜预览图 → ffmpeg 拼带字幕预览片
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  applicationErrorResponseSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import { loadServerEnv } from "../config/env.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import { generateImage } from "../generation/image-generation.js";
import {
  firstAvailableImageModelId,
  resolveImageProviderName,
} from "../generation/providers/registry.js";
import type { RequestAuthenticator } from "../supabase/user.js";
import type { AuthenticatedUser } from "../supabase/user.js";

const execFileAsync = promisify(execFile);

const requestSchema = z.object({
  script: z.string().min(10).max(12000),
  /** Max shots to render (clamped 1..8). */
  maxShots: z.number().int().min(1).max(8).optional(),
});

type StoryboardShot = {
  shot: number;
  visual: string;
  dialogue: string;
  duration: number;
};

type StoryboardJob = {
  id: string;
  status: "running" | "done" | "error";
  phase: string;
  shots: Array<StoryboardShot & { imageUrl?: string }>;
  videoUrl?: string;
  error?: string;
  userId: string;
  createdAt: number;
};

// Self-use single-process MVP: jobs live in memory (a dev-server restart
// simply means re-running the storyboard).
const jobs = new Map<string, StoryboardJob>();

const SYSTEM_PROMPT = `你是专业分镜师。把用户给的脚本拆成镜头表。
要求：最多 {N} 个镜头；每镜给出 visual（画面描述，用于文生图，具体到构图/场景/光线）、dialogue（该镜台词或字幕，可为空字符串）、duration（秒，2-6 之间）。
只输出 JSON 数组，不要任何其他文字，格式：
[{"shot":1,"visual":"...","dialogue":"...","duration":3}]`;

async function splitScriptIntoShots(
  script: string,
  maxShots: number,
): Promise<StoryboardShot[]> {
  const env = loadServerEnv();
  const model = process.env.STORYBOARD_AGENT_MODEL || "gpt-6.1-sol";
  const res = await fetch(`${env.openAIApiBase}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openAIApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT.replace("{N}", String(maxShots)),
        },
        { role: "user", content: script },
      ],
      temperature: 0.4,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `Script split failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`,
    );
  }
  const body = (await res.json()) as any;
  const text: string = body?.choices?.[0]?.message?.content ?? "";
  const match = text.match(/\[[\s\S]*\]/);
  if (!match)
    throw new Error(`Model did not return a shot list: ${text.slice(0, 200)}`);
  const parsed = JSON.parse(match[0]) as Array<Partial<StoryboardShot>>;
  return parsed.slice(0, maxShots).map((s, i) => ({
    shot: i + 1,
    visual: String(s.visual ?? "无画面描述"),
    dialogue: String(s.dialogue ?? ""),
    duration: Math.min(6, Math.max(2, Number(s.duration) || 3)),
  }));
}

async function renderShotImage(visual: string): Promise<Buffer> {
  const model = firstAvailableImageModelId();
  if (!model) throw new Error("No image model configured.");
  const result = await generateImage(resolveImageProviderName(model), {
    model,
    prompt: `电影感分镜预览图，16:9 宽画幅。${visual}`,
    aspectRatio: "16:9",
    quality: "standard",
  });
  const res = await fetch(result.url);
  if (!res.ok)
    throw new Error(`Failed to fetch shot image: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * All ffmpeg paths are RELATIVE and ffmpeg runs with cwd=temp dir — a
 * Windows absolute path (colon + backslashes) cannot be escaped reliably
 * inside a filtergraph string.
 */
async function assembleVideo(
  shots: Array<StoryboardShot & { imagePath: string }>,
): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "loomic-storyboard-"));
  try {
    await copyFile("C:/Windows/Fonts/msyh.ttc", join(dir, "msyh.ttc"));
    const segPaths: string[] = [];
    for (const s of shots) {
      const txtPath = join(dir, `sub-${s.shot}.txt`);
      await writeFile(txtPath, s.dialogue || " ", "utf8");
      const segPath = join(dir, `seg-${s.shot}.mp4`);
      const draw = s.dialogue
        ? ",drawtext=fontfile=msyh.ttc:textfile=" +
          `sub-${s.shot}.txt` +
          ":fontsize=42:fontcolor=white:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h-140:box=1:boxcolor=black@0.45:boxborderw=14"
        : "";
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-loop",
          "1",
          "-i",
          s.imagePath,
          "-t",
          String(s.duration),
          "-vf",
          `scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080${draw}`,
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-r",
          "30",
          "-an",
          segPath,
        ],
        { cwd: dir },
      );
      segPaths.push(segPath);
    }
    const listPath = join(dir, "list.txt");
    await writeFile(
      listPath,
      segPaths.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"),
      "utf8",
    );
    const outPath = join(dir, "storyboard-preview.mp4");
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
        "-c",
        "copy",
        outPath,
      ],
      { cwd: dir },
    );
    return await readFile(outPath);
  } finally {
    void rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function processStoryboardJob(
  job: StoryboardJob,
  user: AuthenticatedUser,
  deps: { uploadService: UploadService; viewerService: ViewerService },
): Promise<void> {
  try {
    const maxShots = 6;
    job.phase = "拆分脚本中…";
    const shots = await splitScriptIntoShots(
      // script text is stored on the job by the route before processing
      (job as any).script as string,
      maxShots,
    );
    job.shots = shots.map((s) => ({ ...s }));

    const dir = await mkdtemp(join(tmpdir(), "loomic-storyboard-img-"));
    try {
      for (let i = 0; i < shots.length; i++) {
        const s = shots[i]!;
        job.phase = `生成第 ${i + 1}/${shots.length} 镜预览图…`;
        const buf = await renderShotImage(s.visual);
        const imagePath = join(dir, `shot-${i}.png`);
        await writeFile(imagePath, buf);
        (s as any).imagePath = imagePath;
        // upload the per-shot preview so it can show in the table
        const uploaded = await deps.uploadService.uploadFile(user, {
          bucket: "project-assets",
          fileName: `storyboard-${job.id}-shot${i + 1}.png`,
          fileBuffer: buf,
          mimeType: "image/png",
          workspaceId: (await deps.viewerService.ensureViewer(user)).workspace
            .id,
        });
        job.shots[i]!.imageUrl = uploaded.url;
      }

      job.phase = "ffmpeg 拼接带字幕预览片…";
      const videoBuf = await assembleVideo(
        shots as Array<StoryboardShot & { imagePath: string }>,
      );
      const uploadedVideo = await deps.uploadService.uploadFile(user, {
        bucket: "project-assets",
        fileName: `storyboard-${job.id}-preview.mp4`,
        fileBuffer: videoBuf,
        mimeType: "video/mp4",
        workspaceId: (await deps.viewerService.ensureViewer(user)).workspace.id,
      });
      job.videoUrl = uploadedVideo.url;
      job.status = "done";
      job.phase = "完成";
    } finally {
      void rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    job.status = "error";
    job.error = error instanceof Error ? error.message : String(error);
    job.phase = "失败";
  }
}

export async function registerStoryboardRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    uploadService: UploadService;
    viewerService: ViewerService;
  },
) {
  app.post("/api/storyboard/preview", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send(
        unauthenticatedErrorResponseSchema.parse({
          error: {
            code: "unauthorized",
            message: "Missing or invalid bearer token.",
          },
        }),
      );
    }
    let payload: z.infer<typeof requestSchema>;
    try {
      payload = requestSchema.parse(request.body);
    } catch {
      return reply.code(400).send(
        applicationErrorResponseSchema.parse({
          error: { code: "invalid_request", message: "Invalid request body." },
        }),
      );
    }
    const job: StoryboardJob = {
      id: randomUUID(),
      status: "running",
      phase: "排队中…",
      shots: [],
      userId: user.id,
      createdAt: Date.now(),
    };
    (job as any).script = payload.script;
    jobs.set(job.id, job);
    void processStoryboardJob(job, user, options);
    return reply.code(202).send({ jobId: job.id });
  });

  app.get("/api/storyboard/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply.code(401).send(
        unauthenticatedErrorResponseSchema.parse({
          error: {
            code: "unauthorized",
            message: "Missing or invalid bearer token.",
          },
        }),
      );
    }
    const { id } = request.params as { id: string };
    const job = jobs.get(id);
    if (!job || job.userId !== user.id) {
      return reply.code(404).send(
        applicationErrorResponseSchema.parse({
          error: { code: "not_found", message: "Storyboard job not found." },
        }),
      );
    }
    return reply.code(200).send({
      id: job.id,
      status: job.status,
      phase: job.phase,
      shots: job.shots,
      videoUrl: job.videoUrl,
      error: job.error,
    });
  });
}
