"use client";

import { LoomicLogo } from "@/components/icons/loomic-logo";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 登录/注册的外壳。
 *
 * 旧版是黑底 + 一个巨大毛玻璃圆斑 + 大圆 Logo，看着像 2021 年的 SaaS 模板。
 * 新版把左边当作一张"说明页"：墨底、宋体大字、编号的能力清单，右边是表单。
 * 只有一件事被强调 —— 你在登录一个能把文件交出去的工作台。
 */

interface AuthShellProps {
  title: string;
  description: string;
  features: string[];
  children: ReactNode;
}

export function AuthShell({
  title,
  description,
  features,
  children,
}: AuthShellProps) {
  return (
    <div className="flex min-h-screen bg-background">
      {/* 左：墨底说明页 */}
      <div className="relative hidden flex-col justify-between bg-[#131519] px-14 py-12 text-[#f0ede6] lg:flex lg:w-1/2">
        <div className="enter flex items-center gap-3">
          <LoomicLogo className="size-6" />
          <span className="text-[15px] font-semibold tracking-[-0.02em]">
            Look
          </span>
          <span className="ml-auto font-mono text-[11px] uppercase tracking-[0.12em] text-[#8b909a]">
            canvas / delivery
          </span>
        </div>

        <div className="max-w-[30ch]">
          <h1
            className="enter type-display-sm"
            style={{ "--enter-delay": "80ms" } as React.CSSProperties}
          >
            {title}
          </h1>

          <p
            className="enter mt-6 text-[15px] leading-[1.85] text-[#a8a49b]"
            style={{ "--enter-delay": "160ms" } as React.CSSProperties}
          >
            {description}
          </p>

          <ul className="mt-12 border-t border-white/12">
            {features.map((text, i) => (
              <li
                key={text}
                className="enter flex items-baseline gap-4 border-b border-white/12 py-4"
                style={
                  {
                    "--enter-delay": `${240 + i * 70}ms`,
                  } as React.CSSProperties
                }
              >
                <span className="font-mono text-[11px] text-[#d8563a]">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-[13.5px] leading-relaxed text-[#e6e2d9]">
                  {text}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between font-mono text-[11px] text-[#9aa1ad]">
          <span>psd · svg · pdf · zip</span>
          <Link href="/" className="link-ink hover:text-[#f0ede6]">
            返回首页
          </Link>
        </div>
      </div>

      {/* 右：表单 */}
      <div className="flex w-full flex-col justify-center px-6 py-12 sm:px-12 lg:w-1/2">
        <div className="enter mx-auto w-full max-w-[352px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <LoomicLogo className="size-6 text-foreground" />
            <span className="text-[15px] font-semibold tracking-[-0.02em]">
              Look
            </span>
          </div>

          <div className="mb-7 flex items-center gap-4">
            <span className="h-px w-8 bg-accent text-accent-foreground" />
            <span className="type-label">登录 / sign in</span>
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
