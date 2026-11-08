import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "登录",
  description: "登录 Look，在 AI 画布上开始创作。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
