import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "灵感发现",
  description:
    "探索 AI 设计案例和社区创作。寻找参考风格，从真实作品里获得灵感。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
