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

export const metadata: Metadata = {
  title: "Look",
  description: "AI-powered creative workspace",
  icons: {
    icon: "/favicon.svg",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Look",
    description: "AI-powered creative workspace",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Look",
    description: "AI-powered creative workspace",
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
