import type { Metadata } from "next";
import Link from "next/link";

// 关于页：只放能核实的事实（这是什么、出处、许可证、技术栈来自哪里）。
// 不写 slogan、不写团队规模、不写联系方式 —— 这些还没定。

export const metadata: Metadata = {
  title: "关于 · Look",
  description:
    "Look 是一个 AI 设计工作台，基于 Loomic（MIT 协议，原作者 fancyboi999）二次开发。",
};

const STACK = [
  "Next.js 15 / React 19",
  "TypeScript 5.7",
  "Fastify 5 + LangGraph Agent",
  "Excalidraw 无限画布",
  "Supabase (PostgreSQL + Storage)",
  "Turborepo + pnpm",
];

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">
        About
      </p>

      <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground">
        关于 Look
      </h1>

      <p className="mt-6 text-base leading-8 text-muted-foreground">
        Look 是一个 AI 设计工作台：在无限画布上跟 AI
        对话，生成画面、摆好位置、继续修改，最后导出分层 PSD、矢量 SVG 或印刷
        PDF。它不是一个只负责出图的网站，而是把「一句话」走到「客户能改的文件」的整段路。
      </p>

      <section className="mt-14 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">出处</h2>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">
          本项目基于 Loomic（MIT 协议，原作者 fancyboi999）二次开发
        </p>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">
          原始项目与其作者信息见上游仓库；本项目在其基础上做了品牌替换、计费链路与导出性能等改动，
          上游的 MIT 许可与版权声明完整保留在仓库根目录的{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
            LICENSE
          </code>{" "}
          文件中。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">技术栈</h2>
        <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {STACK.map((item) => (
            <li key={item} className="text-sm text-muted-foreground">
              · {item}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-14 flex gap-6 text-sm">
        <Link href="/" className="text-foreground underline underline-offset-4">
          返回首页
        </Link>
        <Link
          href="/pricing"
          className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          定价
        </Link>
      </div>
    </main>
  );
}
