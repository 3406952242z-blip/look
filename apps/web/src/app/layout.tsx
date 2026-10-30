import type { Metadata } from "next";

import { LocaleProvider } from "@/lib/i18n";
import type { ReactNode } from "react";
import Script from "next/script";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

import { Providers } from "../components/providers";
import { BuildWatcher } from "../components/build-watcher";

import "./globals.css";

// Geist is latin-only. Exposing it as --font-geist lets globals.css put a CJK
// stack after it; naming it --font-sans made the theme variable reference itself, so
// every Chinese glyph fell through to the browser default (SimSun on Windows).
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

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
    <html lang="zh-CN" className={cn(geist.variable, "scroll-smooth")} suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans antialiased">
        <BuildWatcher />
        <LocaleProvider>
          <Providers>{children}</Providers>
        </LocaleProvider>
        <Script
          src="https://app.lemonsqueezy.com/js/lemon.js"
          strategy="lazyOnload"
        />
      </body>
    </html>
  );
}
