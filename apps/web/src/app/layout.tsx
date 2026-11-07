import type { Metadata } from "next";

import { LocaleProvider } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Geist } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";

import { BuildWatcher } from "../components/build-watcher";
import { ChunkLoadRecovery } from "../components/chunk-load-recovery";
import { GlobalLocaleToggle } from "../components/global-locale-toggle";
import { Providers } from "../components/providers";

import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

// og:image 用相对路径时，Next 需要 metadataBase 才能拼成绝对地址；
// 不设的话生产环境会退化成 http://localhost:3000/og-image.png，分享卡片直接裂图。
const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ??
  process.env.NEXT_PUBLIC_SITE_URL ??
  "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    template: "%s | Look",
    default: "Look — AI 设计工作台",
  },
  description:
    "AI 设计工作台：在无限画布上与 AI 协作，从想法到作品。AI-powered creative workspace.",
  icons: {
    icon: "/favicon.svg",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Look — AI 设计工作台",
    description:
      "AI 设计工作台：在无限画布上与 AI 协作，从想法到作品。",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Look — AI 设计工作台",
    description:
      "AI 设计工作台：在无限画布上与 AI 协作，从想法到作品。",
    images: ["/og-image.png"],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="zh-CN"
      className={cn(geist.variable, "scroll-smooth")}
      suppressHydrationWarning
    >
      {/*
        分享页的图直接来自 Supabase Storage，是另一个域名。
        实测第一次取图光 TLS 握手就 2.7 秒 —— 提前建连，把这 2.7 秒挪到用户看不见的地方。
      */}
      <link
        rel="preconnect"
        href={process.env.NEXT_PUBLIC_SUPABASE_URL}
        crossOrigin="anonymous"
      />
      <link rel="dns-prefetch" href={process.env.NEXT_PUBLIC_SUPABASE_URL} />
      <body className="min-h-screen bg-background font-sans antialiased">
        <BuildWatcher />
        <ChunkLoadRecovery />
        <LocaleProvider>
          <Providers>{children}</Providers>
          <GlobalLocaleToggle />
        </LocaleProvider>
        <Script
          src="https://app.lemonsqueezy.com/js/lemon.js"
          strategy="lazyOnload"
        />
      </body>
    </html>
  );
}
