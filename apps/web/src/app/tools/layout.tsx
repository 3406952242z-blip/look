import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "工具箱",
  description:
    "AI 抠图、描摹转曲、取色换色、白底图预览 — 一站式的在线 AI 设计小工具。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
