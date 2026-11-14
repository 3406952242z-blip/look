import type { Metadata } from "next";

/**
 * 内部诊断页：路由要留（loading-preview 是新建项目开标签页的依赖），
 * 但绝不进搜索引擎。
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
