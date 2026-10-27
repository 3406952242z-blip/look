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
