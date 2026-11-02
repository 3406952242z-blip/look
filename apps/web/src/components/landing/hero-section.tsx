"use client";

import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

/**
 * Hero —— 首页唯一一个把话说完的地方。
 *
 * 右边不是"卡片叠放"，是一台打开着的编辑器：真作品在画布里、选中框带
 * 控制点、右边是图层列表。客户关心的不是"AI 多聪明"，是"我拿到的东西
 * 能不能改"，所以要把"能改"这件事画出来。
 *
 * 两条硬规矩（上一版踩过）：
 * 1. 文案入场用 CSS 动画，不用 JS 控制 opacity —— 动画没跑完也必须看到整句话。
 * 2. 每行字数固定，字号用 vw 收着走，任何宽度都不许换行。
 */

const LINES = ["一句话下去，", "拿到的不是图，", "是能改的文件。"];

const SPECS = [
  { num: "01", name: "PSD 分层", note: "文字仍是文字；图片各自独立" },
  { num: "02", name: "SVG 转曲", note: "不依赖对方装了什么字体" },
  { num: "03", name: "PDF 提案", note: "一元素一页，A4 自动横竖" },
];

const LAYERS = [
  { name: "底图", meta: "image", swatch: "bg-foreground/15" },
  { name: "形状", meta: "vector", swatch: "bg-foreground/30" },
  { name: "文字", meta: "text", swatch: "bg-accent/70" },
];

/** 选中框：四个角控制点 + 一条尺寸标注，这是编辑器的语言，不是装饰。 */
function Selection() {
  return (
    <div className="pointer-events-none absolute left-[16%] top-[38%] h-[26%] w-[44%] border border-accent">
      {[
        "-left-[3px] -top-[3px]",
        "-right-[3px] -top-[3px]",
        "-left-[3px] -bottom-[3px]",
        "-right-[3px] -bottom-[3px]",
      ].map((pos) => (
        <span key={pos} className={cn("absolute size-1.5 bg-accent text-accent-foreground", pos)} />
      ))}
      <span className="absolute -top-6 left-0 whitespace-nowrap bg-accent px-1.5 py-0.5 font-mono text-[11px] leading-none text-white">
        320 × 96
      </span>
    </div>
  );
}

function EditorFrame() {
  const { t } = useLocale();

  return (
    <div className="border border-border bg-card shadow-[0_24px_60px_-40px_rgba(22,24,28,0.5)]">
      {/* 标题条 */}
      <div className="flex h-9 items-center justify-between border-b border-border px-3">
        <span className="font-mono text-[11px] text-muted-foreground">
          roastery-no3
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span className="size-1 rounded-full bg-success" />
          {t("已保存")}
        </span>
      </div>

      <div className="grid grid-cols-[1fr_112px]">
        {/* 画布 */}
        <div className="relative bg-[#131519] p-3">
          <Image
            src="/images/showcase/showcase-6.jpg"
            alt={t("画布里的作品")}
            width={1200}
            height={900}
            priority
            sizes="(max-width: 1024px) 100vw, 420px"
            className="aspect-[4/3] w-full object-cover"
          />
          <Selection />
        </div>

        {/* 图层列表 */}
        <div className="border-l border-border">
          <p className="border-b border-border px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
            {t("图层")}
          </p>
          {LAYERS.map((l, i) => (
            <div
              key={l.name}
              className={cn(
                "flex items-center gap-2 px-2.5 py-2",
                i === 2 ? "bg-secondary" : "",
              )}
            >
              <span
                className={cn("size-4 shrink-0 border border-border", l.swatch)}
              />
              <span className="min-w-0">
                <span className="block truncate text-[11.5px] leading-tight">
                  {t(l.name)}
                </span>
                <span className="block font-mono text-[11px] leading-tight text-muted-foreground">
                  {l.meta}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 底部导出条 */}
      <div className="flex items-center justify-between border-t border-border px-3 py-2">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
          export
        </span>
        <span className="flex items-center gap-2 font-mono text-[11px] text-foreground/80">
          PSD <span className="text-border">/</span> SVG{" "}
          <span className="text-border">/</span> PDF
        </span>
      </div>
    </div>
  );
}

export function HeroSection() {
  const { t } = useLocale();

  const delay = (ms: number) =>
    ({ "--enter-delay": `${ms}ms` }) as React.CSSProperties;

  return (
    <section className="relative">
      <div className="mx-auto w-full max-w-[1240px] px-6 pt-14 sm:px-10 lg:pt-20">
        <div className="enter flex items-center gap-4" style={delay(0)}>
          <span className="h-px w-10 bg-accent text-accent-foreground" />
          <span className="type-label">Look · {t("画布 / 交付")}</span>
        </div>

        <div className="mt-5 grid items-start gap-16 pb-12 lg:mt-6 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16 lg:pb-16">
          <div className="flex h-full flex-col">
            <h1 className="type-display text-foreground">
              {LINES.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-[0.08em]">
                  <span
                    className="enter block will-change-transform"
                    style={delay(80 + i * 70)}
                  >
                    {line}
                  </span>
                </span>
              ))}
            </h1>

            <p className="type-lede enter mt-4 max-w-[38ch]" style={delay(300)}>
              {t(
                "画布上生成、拆层、转曲、裁切、导出。客户拿到的是能继续改的结构，不是一张截图。",
              )}
            </p>

            <div
              className="enter mt-5 flex flex-wrap items-center gap-3"
              style={delay(360)}
            >
              <Link
                href="/canvas"
                className="key-press group inline-flex h-12 items-center gap-3 bg-foreground px-6 text-[14px] font-medium tracking-[-0.01em] text-background hover:bg-accent hover:text-accent-foreground"
              >
                {t("开一张画布")}
                <ArrowUpRight
                  className="size-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  strokeWidth={1.7}
                />
              </Link>
              <Link
                href="/explore"
                className="key-press inline-flex h-12 items-center border border-border px-6 text-[14px] text-foreground/80 hover:border-foreground/40 hover:text-foreground"
              >
                {t("看别人做了什么")}
              </Link>
            </div>

            <dl className="mt-7 grid grid-cols-1 gap-x-8 border-t border-border pt-1 sm:grid-cols-3">
              {SPECS.map((spec, i) => (
                <div
                  key={spec.num}
                  className="enter border-b border-border py-4 sm:border-b-0"
                  style={delay(420 + i * 60)}
                >
                  <dt className="type-label">{spec.num}</dt>
                  <dd className="mt-2">
                    <span className="block text-[14px] font-medium tracking-[-0.01em]">
                      {t(spec.name)}
                    </span>
                    <span className="mt-1 block text-[12.5px] leading-relaxed text-muted-foreground">
                      {t(spec.note)}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="enter relative" style={delay(140)}>
            <EditorFrame />
            <p className="mt-4 font-mono text-[12px] tracking-[0.01em] text-muted-foreground">
              {t("选中一层就能改；关掉机器也还是这四样格式。")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
