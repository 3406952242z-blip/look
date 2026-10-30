import type { FastifyInstance } from "fastify";

/**
 * Proxy endpoint for fetching external images server-side, bypassing browser CORS restrictions.
 * Used by the frontend to load generated images into Excalidraw canvas.
 */
export function registerImageProxyRoute(app: FastifyInstance) {
  // Build allowed domains list: static CDNs + dynamic Supabase host
  const staticAllowed = [
    "replicate.delivery",
    "replicate.com",
    "pbxt.replicate.delivery",
    "supabase.co",
  ];

  const supabaseUrl = process.env.SUPABASE_URL;
  const dynamicAllowed = supabaseUrl
    ? (() => {
        try {
          return [new URL(supabaseUrl).hostname];
        } catch {
          return [];
        }
      })()
    : [];

  const allowed = [...staticAllowed, ...dynamicAllowed];

  app.get<{
    Querystring: { url: string };
  }>("/api/proxy-image", async (request, reply) => {
    const { url } = request.query;

    if (!url || typeof url !== "string") {
      return reply.status(400).send({ error: "Missing url parameter" });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return reply.status(400).send({ error: "Invalid URL" });
    }

    // 后缀匹配必须带点边界：`endsWith("supabase.co")` 会放过 evilsupabase.co，
    // 攻击者注册这种域名即可把本接口当成任意 URL 的取回通道。
    const hostname = parsedUrl.hostname.toLowerCase();
    const allowedHost = allowed.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
    if (!allowedHost) {
      return reply.status(403).send({ error: "Domain not allowed" });
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return reply.status(400).send({ error: "Unsupported protocol" });
    }

    try {
      // redirect: "manual" —— 不允许被允许的域名 302 到内网/元数据地址（SSRF 的经典绕法）
      const response = await fetch(parsedUrl, { redirect: "manual" });
      if (response.status >= 300 && response.status < 400) {
        return reply.status(400).send({ error: "Redirects are not followed" });
      }
      if (!response.ok) {
        return reply
          .status(response.status)
          .send({ error: "Upstream fetch failed" });
      }

      const contentType =
        response.headers.get("content-type") ?? "application/octet-stream";
      // 只回图片，且限制体积：否则这里就是一个任意大文件的中转下载器
      if (!contentType.startsWith("image/")) {
        return reply.status(415).send({ error: "Not an image" });
      }
      const MAX_BYTES = 15 * 1024 * 1024;
      const declared = Number(response.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) {
        return reply.status(413).send({ error: "Image too large" });
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > MAX_BYTES) {
        return reply.status(413).send({ error: "Image too large" });
      }

      return reply
        .header("content-type", contentType)
        .header("cache-control", "public, max-age=86400")
        .send(buffer);
    } catch {
      return reply.status(502).send({ error: "Failed to fetch image" });
    }
  });
}
