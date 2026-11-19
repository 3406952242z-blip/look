import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 允许用 LOOK_DIST_DIR 把构建产物写到独立目录。
  // 用途：在不影响 .next（现有生产构建）的前提下，用另一套环境变量跑一遍，
  // 例如指向本地 Postgres 栈做端到端验证。
  ...(process.env.LOOK_DIST_DIR ? { distDir: process.env.LOOK_DIST_DIR } : {}),
  // 只有打桌面安装包时才开 standalone：产出一个自带依赖的最小可运行目录，
  // 体积从 890MB 降到 150MB 左右。默认关闭，普通 build/start 行为完全不变。
  ...(process.env.LOOK_STANDALONE ? { output: "standalone" as const } : {}),
  // Next 15.5 已经删掉 experimental.webpackBuildWorker：留着它会被 dev overlay
  // 计成一个 Issue（就是界面上那个「1 Issue」徽标），实际什么也不做。
  // devIndicators:false 是 Next 15.5 认可的形式，保留。
  devIndicators: false,
  // rewrite 代理默认 30 秒就掐连接。生图上游实测 35 秒才回，用户看到的是
  // 「正在生成图片…」永久转圈 + 服务端 ECONNRESET（请求明明成功了）。
  // 这里放宽到 5 分钟，真正该管超时的是生成层自己。
  experimental: { proxyTimeout: 300_000 },
  // Same-origin mode: when the page is served straight from :3000 (launcher
  // opens localhost:3000), forward /api to the fastify server. The :8080
  // gateway remains the primary entry (it also handles the WebSocket).
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `http://127.0.0.1:${process.env.LOOMIC_SERVER_PORT || 3002}/api/:path*`,
      },
    ];
  },
  // Prerendered HTML ships with `cache-control: s-maxage=31536000`, and that HTML
  // names the exact chunk files of the build that produced it. A browser that
  // heuristically caches it keeps asking for chunks that no longer exist, and the
  // page sits on the loading screen forever — a new tab on the same URL does not
  // help, only clearing the cache does. Chunk files are content-hashed and stay
  // cacheable; the documents must always be revalidated.
  async headers() {
    return [
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/:path((?!_next/).*)",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
    ];
  },
  typescript: {
    // 之前是 true：构建会吞掉所有 TS 错误，"构建成功"因此不代表代码正确 ——
    // 实测一次 i18n 字典出现重复 key（TS1117）构建照样绿灯。
    // 现在 typecheck 全绿了，把闸门关上：以后 TS 报错会直接挡住构建。
    ignoreBuildErrors: false,
  },
  env: {
    NEXT_PUBLIC_SERVER_BASE_URL: process.env.NEXT_PUBLIC_SERVER_BASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
};

export default nextConfig;
