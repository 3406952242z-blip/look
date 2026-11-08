import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "定价方案",
  description:
    "为每一位创作者而定价 — 从免费开始，按需升级。AI 设计工作台，积分制付费，不浪费。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
