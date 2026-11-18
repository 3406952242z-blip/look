import type { FastifyInstance, FastifyReply } from "fastify";
import sharp from "sharp";

import type { AssetLibraryService } from "../features/assets/asset-library-service.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { RequestAuthenticator } from "../supabase/user.js";

// ---------------------------------------------------------------------------
// 灵感采集：给探索页用的两个接口
//
//   1) POST /api/inspiration/extract  { url }
//      抓一次目标页面，读它的社交元数据（og:/twitter:），拼出一条可直接用的
//      中文提示词草稿 + 主图。本地版没有付费模型，所以这里**不是**让模型看图
//      说话，而是把页面自己声明的标题/描述/站点，套进设计提示词的骨架里 ——
//      能提的提，提不到的留占位，用户自己改两个字就能开工。
//
//   2) POST /api/inspiration/collect  { imageUrl, title?, site? }
//      把这张图服务端下载下来（前端直连会被 CORS 挡），走素材库同一条写入路径
//      落到本地存储桶 + assets 表，标签打「灵感收藏」。
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 12_000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

type InspirationRouteOptions = {
  auth: RequestAuthenticator;
  assets: AssetLibraryService;
  viewerService: ViewerService;
};

function unescapeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/** 读 <meta property|name="x" content="y">，大小写与属性顺序都不敏感 */
function readMeta(html: string, key: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)\s*=\s*["']${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>`,
    "i",
  );
  const tag = html.match(pattern)?.[0];
  if (!tag) return null;
  const content = tag.match(/content\s*=\s*["']([^"']*)["']/i)?.[1];
  return content ? unescapeHtml(content).trim() : null;
}

function readTitle(html: string): string | null {
  const og = readMeta(html, "og:title") ?? readMeta(html, "twitter:title");
  if (og) return og;
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return title ? unescapeHtml(title).trim() : null;
}

function absoluteUrl(candidate: string | null, base: string): string | null {
  if (!candidate) return null;
  try {
    return new URL(candidate, base).toString();
  } catch {
    return null;
  }
}

function siteName(pageUrl: string): string {
  try {
    return new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    return "网页";
  }
}

function buildPromptDraft(input: {
  title: string | null;
  description: string | null;
  site: string;
  keywords: string | null;
}): string {
  // 页面标题通常是站点 slogan（「Awwwards - Website Awards…」），塞进「主体」会让
  // 提示词变成一句废话。标题只当出处，主体留给用户替换成自己的东西。
  const title = input.title?.replace(/\s*[-|–]\s*.*$/, "").slice(0, 40) ?? null;
  // 站点描述常是一整段 SEO 文案，取第一个短句当调性，别把「汇聚AI设计、平面设计…」
  // 整段塞进提示词里
  const mood =
    input.description?.split(/[，,。.;；|]/)[0]?.trim().slice(0, 40) ||
    input.keywords?.slice(0, 30) ||
    "干净、有呼吸感";
  const lines = [
    "主体：照着参考图里的主体画（换成你自己的产品 / 品牌名）",
    `参考：${title ? `《${title}》` : "这件作品"} · ${input.site} —— 调性是「${mood}」`,
    "构图：视觉重心居中偏上，四周留白充足，不要塞满",
    "光线：柔和均匀，不要硬阴影",
    "配色：沿用参考图的色相，最多三种主色，低饱和",
    "质感：哑光平面，无金属、无霓虹、无颗粒",
    "比例：3:4 竖版",
    "不要：文字水印、贴纸感元素、过度渐变",
  ];
  return lines.join("\n");
}


async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
        ...(init.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function requireUser(
  request: any,
  auth: RequestAuthenticator,
  reply: FastifyReply,
) {
  const user = await auth.authenticate(request);
  if (!user) {
    reply.code(401).send({
      error: { code: "unauthorized", message: "Missing or invalid bearer token." },
    });
    return null;
  }
  return user;
}

export async function registerInspirationRoutes(
  app: FastifyInstance,
  options: InspirationRouteOptions,
) {
  app.post<{ Body: { url?: string } }>(
    "/api/inspiration/extract",
    async (request, reply) => {
      const rawUrl = request.body?.url?.trim();
      if (!rawUrl) {
        return reply.code(400).send({
          error: { code: "bad_request", message: "需要一个网址。" },
        });
      }
      let pageUrl: string;
      try {
        pageUrl = new URL(rawUrl).toString();
      } catch {
        return reply.code(400).send({
          error: { code: "bad_request", message: "这个网址看起来不完整。" },
        });
      }
      try {
        const response = await fetchWithTimeout(pageUrl);
        if (!response.ok) {
          return reply.code(422).send({
            error: {
              code: "extract_failed",
              message: `对方站点返回 ${response.status}，页面没打开。`,
            },
          });
        }
        const html = (await response.text()).slice(0, 400_000);
        const site = siteName(pageUrl);
        const title = readTitle(html);
        const description =
          readMeta(html, "og:description") ??
          readMeta(html, "twitter:description") ??
          readMeta(html, "description");
        const keywords = readMeta(html, "keywords");
        const imageUrl =
          absoluteUrl(readMeta(html, "og:image"), pageUrl) ??
          absoluteUrl(readMeta(html, "twitter:image"), pageUrl);
        return reply.send({
          site,
          pageUrl,
          title,
          description,
          imageUrl,
          prompt: buildPromptDraft({ title, description, site, keywords }),
          // 页面什么都没声明时，让界面提示用户「这个站点不给读」，而不是假装成功
          thin: !title && !description && !imageUrl,
        });
      } catch (error) {
        const aborted = (error as Error)?.name === "AbortError";
        return reply.code(aborted ? 504 : 502).send({
          error: {
            code: aborted ? "extract_timeout" : "extract_failed",
            message: aborted
              ? "对方站点 12 秒没响应，换个链接或稍后再试。"
              : "抓不到这个页面，可能被站点挡了。",
          },
        });
      }
    },
  );

  app.post<{
    Body: { imageUrl?: string; title?: string; site?: string };
  }>("/api/inspiration/collect", async (request, reply) => {
    const user = await requireUser(request, options.auth, reply);
    if (!user) return;
    const imageUrl = request.body?.imageUrl?.trim();
    if (!imageUrl) {
      return reply.code(400).send({
        error: { code: "bad_request", message: "这张图没有地址，收藏不了。" },
      });
    }
    try {
      const response = await fetchWithTimeout(imageUrl, {
        headers: { accept: "image/*" },
      });
      if (!response.ok) {
        return reply.code(422).send({
          error: {
            code: "collect_failed",
            message: `图片地址返回 ${response.status}。`,
          },
        });
      }
      const declared = response.headers.get("content-type")?.split(";")[0]?.trim();
      const ext = (imageUrl.split("?")[0]?.split(".").pop() ?? "").toLowerCase();
      const mimeType = declared?.startsWith("image/")
        ? declared
        : (MIME_BY_EXT[ext] ?? "image/jpeg");
      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
        return reply.code(413).send({
          error: { code: "too_large", message: "这张图超过 20MB，存不下。" },
        });
      }
      const buffer = Buffer.from(arrayBuffer);
      const metadata = await sharp(buffer)
        .metadata()
        .catch(() => ({ width: undefined, height: undefined }));
      const viewer = await options.viewerService.ensureViewer(user);
      const name =
        request.body?.title?.slice(0, 60) ||
        decodeURIComponent(imageUrl.split("/").pop() ?? "灵感素材").slice(0, 60);
      const asset = await options.assets.createFromBuffer(user, {
        workspaceId: viewer.workspace.id,
        name,
        source: "upload",
        mimeType,
        buffer,
        tags: ["灵感收藏", request.body?.site ?? "网页"],
        ...(metadata.width ? { width: metadata.width } : {}),
        ...(metadata.height ? { height: metadata.height } : {}),
      });
      return reply.code(201).send({ asset });
    } catch (error) {
      const aborted = (error as Error)?.name === "AbortError";
      return reply.code(aborted ? 504 : 502).send({
        error: {
          code: aborted ? "collect_timeout" : "collect_failed",
          message: aborted ? "下载超时。" : "这张图下载失败，可能不允许外链。",
        },
      });
    }
  });
}