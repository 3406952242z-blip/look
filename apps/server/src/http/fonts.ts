import type { FastifyInstance } from "fastify";
import { ProxyAgent, fetch as undiciFetch } from "undici";
import type { ServerEnv } from "../config/env.js";
import {
  loadFontFile,
  loadFontWoff2,
  sanitizeFamily,
} from "../features/fonts/font-file.js";

type GoogleFontItem = {
  family: string;
  category: string;
  variants: string[];
};

type FontsCache = {
  fonts: GoogleFontItem[];
  fetchedAt: number;
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

let fontsCache: FontsCache | null = null;

function getProxyDispatcher() {
  const proxyUrl =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.GLOBAL_AGENT_HTTP_PROXY;
  if (!proxyUrl) return undefined;
  return new ProxyAgent(proxyUrl);
}

async function loadGoogleFonts(apiKey: string): Promise<GoogleFontItem[]> {
  if (!apiKey) return [];

  const url = `https://www.googleapis.com/webfonts/v1/webfonts?key=${apiKey}&sort=popularity`;
  const dispatcher = getProxyDispatcher();
  const res = await undiciFetch(url, dispatcher ? { dispatcher } : {});
  if (!res.ok) {
    console.error(`Google Fonts API error: ${res.status}`);
    return fontsCache?.fonts ?? [];
  }

  const data = (await res.json()) as {
    items: Array<{ family: string; category: string; variants: string[] }>;
  };
  return (data.items ?? []).map((item) => ({
    family: item.family,
    category: item.category,
    variants: item.variants,
  }));
}

async function getCachedFonts(apiKey: string): Promise<GoogleFontItem[]> {
  if (fontsCache && Date.now() - fontsCache.fetchedAt < CACHE_TTL_MS) {
    return fontsCache.fonts;
  }
  const fonts = await loadGoogleFonts(apiKey);
  if (fonts.length > 0) {
    fontsCache = { fonts, fetchedAt: Date.now() };
  }
  return fonts;
}

export function registerFontsRoutes(
  app: FastifyInstance,
  options: { env: ServerEnv },
) {
  app.get("/api/fonts", async (request, reply) => {
    const { search, category } = request.query as {
      search?: string;
      category?: string;
    };

    let fonts = await getCachedFonts(options.env.googleFontsApiKey ?? "");

    if (search) {
      const q = search.toLowerCase();
      fonts = fonts.filter((f) => f.family.toLowerCase().includes(q));
    }
    if (category) {
      fonts = fonts.filter((f) => f.category === category);
    }

    return reply.send({ fonts });
  });

  /**
   * 给 SVG 转曲用的字体文件。
   * 字体来自 Google Fonts（OFL/Apache 等开放授权），我们只做一次转取 + 缓存。
   */
  app.get("/api/fonts/file", async (request, reply) => {
    const { family, weight } = request.query as {
      family?: string;
      weight?: string;
    };
    const safe = sanitizeFamily(family ?? "");
    if (!safe) {
      reply.code(400);
      return { error: "family_required" };
    }
    const parsedWeight = Number(weight ?? 400) >= 600 ? 700 : 400;
    const font = await loadFontFile(safe, parsedWeight);
    if (!font) {
      // 不 500：这只是"这个字体转不了曲"，调用方降级保留文字
      reply.code(404);
      return { error: "font_unavailable", family: safe };
    }
    reply
      .header("content-type", "font/ttf")
      .header("cache-control", "public, max-age=604800")
      .header("x-font-key", font.key);
    return reply.send(font.data);
  });

  /**
   * 给画布用的 woff2。
   *
   * 目的不是"好看"，是"每台机器上长得一样"：画布文字原来落到系统字体上，
   * 同一份设计在两台电脑上字宽、字形都不同，导出的路径也跟着不同。
   * 这里把随包的开源字体发给浏览器，画布、SVG 转曲、PSD 位图三处吃同一份文件。
   */
  app.get("/api/fonts/web", async (request, reply) => {
    const { family, weight } = request.query as {
      family?: string;
      weight?: string;
    };
    const safe = sanitizeFamily(family ?? "");
    if (!safe) {
      reply.code(400);
      return { error: "family_required" };
    }
    const font = await loadFontWoff2(
      safe,
      Number(weight ?? 400) >= 600 ? 700 : 400,
    );
    if (!font) {
      reply.code(404);
      return { error: "font_unavailable", family: safe };
    }
    reply
      .header("content-type", "font/woff2")
      .header("cache-control", "public, max-age=31536000, immutable")
      .header("access-control-allow-origin", "*");
    return reply.send(font.data);
  });
}
