import type { Metadata } from "next";

import { LocaleProvider } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  Instrument_Sans,
  Instrument_Serif,
  JetBrains_Mono,
} from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";

import { BuildWatcher } from "../components/build-watcher";
import { ChunkLoadRecovery } from "../components/chunk-load-recovery";
import { CommandPalette } from "../components/command-palette";
import { GlobalLocaleToggle } from "../components/global-locale-toggle";
import { Providers } from "../components/providers";

import "./globals.css";

const sans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

/**
 * 展示字体只吃拉丁字母和数字，中文字形落给系统宋体（见 globals.css 的
 * --font-display-stack）。中文标题用宋、正文用黑、数字用等宽 —— 这是排版上的
 * 分工，不是随手挑三个字体。
 */
const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display-var",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-var",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Look",
  description: "一张能改、能分层、能交出文件的画布",
  icons: {
    icon: "/favicon.svg",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Look",
    description: "一张能改、能分层、能交出文件的画布",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Look",
    description: "一张能改、能分层、能交出文件的画布",
    images: ["/og-image.png"],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="zh-CN"
      className={cn(
        sans.variable,
        display.variable,
        mono.variable,
        "scroll-smooth",
      )}
      suppressHydrationWarning
    >
      <body className="paper min-h-screen bg-background font-sans antialiased">
        <BuildWatcher />
        <ChunkLoadRecovery />
        <LocaleProvider>
          <Providers>{children}</Providers>
          <GlobalLocaleToggle />
          <CommandPalette />
        </LocaleProvider>
        <Script
          src="https://app.lemonsqueezy.com/js/lemon.js"
          strategy="lazyOnload"
        />
      </body>
    </html>
  );
}
