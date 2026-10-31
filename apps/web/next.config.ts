import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  experimental: {
    // The Windows recovery environment stalls inside the webpack build worker.
    ...(process.platform === "win32" ? { webpackBuildWorker: false } : {}),
  },
  // Same-origin mode: when the page is served straight from :3000 (launcher
  // opens localhost:3000), forward /api to the fastify server. The :8080
  // gateway remains the primary entry (it also handles the WebSocket).
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `http://127.0.0.1:${process.env.LOOMIC_SERVER_PORT || 3001}/api/:path*`,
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
    ignoreBuildErrors: true,
  },
  env: {
    NEXT_PUBLIC_SERVER_BASE_URL: process.env.NEXT_PUBLIC_SERVER_BASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
};

export default nextConfig;
