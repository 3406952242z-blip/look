import type { MetadataRoute } from "next";

/**
 * @seo — 只放行公开可索引页；工作台内部页与诊断页一律禁抓。
 *
 * 注意：/loading-preview 是「新建项目时先开一个空白标签页」的功能依赖，
 * 不能删路由，但绝不能进搜索引擎（否则用户搜到一堆白屏页）。
 */
const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
  "http://localhost:8080";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing", "/tools", "/explore", "/login", "/signup"],
        disallow: [
          "/api/",
          "/home",
          "/canvas",
          "/projects",
          "/project/",
          "/settings",
          "/brand-kit",
          "/skills",
          "/commissions",
          "/connectors",
          "/memories",
          "/toolbox",
          "/discover",
          "/ui-check",
          "/loading-preview",
        ],
      },
    ],
    sitemap: `${APP_URL}/sitemap.xml`,
    host: APP_URL,
  };
}
