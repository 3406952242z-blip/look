import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { tool } from "langchain";
import { z } from "zod";

import { insertImageElement } from "../../features/canvas/canvas-element-writer.js";

const execFileAsync = promisify(execFile);
const CANVAS_BUCKET = "project-assets";

/**
 * extract_video_keyframes — evenly sample keyframes from a reference video
 * with ffmpeg and drop them onto the current canvas as image elements.
 * Powers TapNow-style "参考视频 → 分镜解析" without any extra model key.
 */
export function createVideoFramesTool(deps: {
  createUserClient: (accessToken: string) => any;
  pushToCanvas?: (canvasId: string, message: unknown) => void;
}) {
  return tool(
    async (input: { videoUrl: string; frames?: number }, config) => {
      const accessToken = (config as any)?.configurable?.access_token;
      const canvasId = (config as any)?.configurable?.canvas_id;
      if (!accessToken) {
        return JSON.stringify({ error: "No access token available" });
      }
      if (!canvasId) {
        return JSON.stringify({
          error:
            "此工具需要在画布会话中使用（缺少 canvas_id）。请让用户在画布右侧聊天框中发起这个请求。",
        });
      }
      if (!input.videoUrl) {
        return JSON.stringify({
          error: "缺少 videoUrl（storage 路径或 http URL）",
        });
      }

      const client = deps.createUserClient(accessToken);
      const dir = await mkdtemp(join(tmpdir(), "look-frames-"));
      try {
        // 1) obtain the video bytes (storage object path or direct http URL)
        const videoPath = join(dir, "input.mp4");
        if (/^https?:\/\//i.test(input.videoUrl)) {
          const res = await fetch(input.videoUrl);
          if (!res.ok) {
            return JSON.stringify({
              error: `下载视频失败: HTTP ${res.status}`,
            });
          }
          await writeFile(videoPath, Buffer.from(await res.arrayBuffer()));
        } else {
          const { data, error } = await client.storage
            .from(CANVAS_BUCKET)
            .download(input.videoUrl);
          if (error || !data) {
            return JSON.stringify({
              error: `Storage 中找不到视频: ${error?.message ?? "no data"}`,
            });
          }
          await writeFile(videoPath, Buffer.from(await data.arrayBuffer()));
        }

        // 2) probe dimensions + duration
        const { stdout: probeOut } = await execFileAsync(
          "ffprobe",
          [
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,duration",
            "-of",
            "json",
            "input.mp4",
          ],
          { cwd: dir },
        );
        const stream = JSON.parse(probeOut)?.streams?.[0] ?? {};
        const vw = Number(stream.width) || 1280;
        const vh = Number(stream.height) || 720;
        const duration = Number(stream.duration) || 0;
        if (duration <= 0) {
          return JSON.stringify({ error: "无法读取视频时长，文件可能损坏" });
        }

        // 3) evenly sample frames and land each on the canvas
        const n = Math.min(Math.max(input.frames ?? 6, 2), 12);
        const outH = Math.max(Math.round((768 * vh) / vw / 2) * 2, 2);
        const landed: number[] = [];
        for (let i = 0; i < n; i++) {
          const t = (duration * (i + 0.5)) / n;
          const outName = `frame-${i}.png`;
          await execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-ss",
              t.toFixed(2),
              "-i",
              "input.mp4",
              "-frames:v",
              "1",
              "-vf",
              `scale=768:${outH}`,
              outName,
            ],
            { cwd: dir },
          );
          const buf = await readFile(join(dir, outName));
          const objectPath = `${canvasId}/frames/${randomUUID()}.png`;
          // Direct user uploads to project-assets are RLS-restricted, so the
          // keyframe upload goes through the service client when available
          // (same precedent as the image-generation persist path).
          const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
          const svcUrl =
            process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
          const uploader =
            svcKey && svcUrl ? createClient(svcUrl, svcKey) : client;
          const { error: upErr } = await uploader.storage
            .from(CANVAS_BUCKET)
            .upload(objectPath, buf, {
              contentType: "image/png",
              upsert: false,
            });
          if (upErr) {
            console.warn("[video-frames] frame upload failed:", upErr.message);
            continue;
          }
          await insertImageElement(client, {
            canvasId,
            objectPath,
            mimeType: "image/png",
            width: 768,
            height: outH,
            title: `参考帧 ${i + 1}/${n} · ${t.toFixed(1)}s`,
          });
          landed.push(Number(t.toFixed(1)));
        }

        deps.pushToCanvas?.(canvasId, {
          type: "canvas.sync",
          timestamp: new Date().toISOString(),
        });

        return JSON.stringify({
          framesInserted: landed.length,
          timestampsSeconds: landed,
          note: "关键帧已作为图片元素放到画布上（标题含时间戳）。请基于这些帧，为用户输出分镜解析表：每个镜头的景别、运镜、构图要点、节奏，并给出可复用的 AI 提示词建议。",
        });
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
    {
      name: "extract_video_keyframes",
      description:
        "从参考视频中均匀抽取关键帧并直接放到当前画布上。用于'分镜解析/参考视频分析'场景：videoUrl 可以是画布视频元素的 storage 路径（如 '<canvasId>/videos/xxx.mp4'）或公开 http URL。抽完帧后请基于帧内容输出分镜解析。",
      schema: z.object({
        videoUrl: z.string().describe("视频 storage 路径或 http(s) URL"),
        frames: z.number().optional().describe("抽取帧数，默认 6，范围 2-12"),
      }),
    },
  );
}
