"use client";

import { LoomicLogo } from "@/components/icons/loomic-logo";
import { fetchExplore } from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";
import type { ExploreResponse } from "@loomic/shared";
import Link from "next/link";
import { useEffect, useState } from "react";

type ExploreSkill = ExploreResponse["skills"][number];

export default function ExplorePage() {
  const { t } = useLocale();
  const [data, setData] = useState<ExploreResponse | null>(null);
  const [error, setError] = useState("");
  // 卡片就地展开，不再把人甩到 /skills 整页去
  const [previewSkill, setPreviewSkill] = useState<ExploreSkill | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  useEffect(() => {
    fetchExplore()
      .then(setData)
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "探索页加载失败"),
      );
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPreviewSkill(null);
      setLightbox(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <main className="min-h-screen bg-[#f5f3ec] text-[#191a17]">
      <header className="sticky top-0 z-20 border-b border-black/10 bg-[#f5f3ec]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between px-6 py-5 sm:px-10">
          <Link href="/" className="flex items-center gap-3">
            <LoomicLogo className="size-9" />
            <span className="font-semibold">Look Explore</span>
          </Link>
          <div className="flex gap-2">
            <Link
              className="rounded-full border border-black/15 px-4 py-2 text-sm"
              href="/profile"
            >
              {t("我的主页")}
            </Link>
            <Link
              className="rounded-full bg-[#191a17] px-4 py-2 text-sm text-white"
              href="/home"
            >
              {t("开始创作")}
            </Link>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-[1600px] px-6 py-14 sm:px-10">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[.24em] text-[#6d725f]">
          Community field notes
        </p>
        <h1 className="max-w-4xl text-4xl font-semibold tracking-[-.04em] sm:text-6xl">
          {t("看真实案例，带着结构直接开始。")}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-black/60">
          {t(
            "公开技能案例与创作者作品汇集于此。浏览不需要登录；收藏、发布与启动任务需要你的账号。",
          )}
        </p>
        {error ? (
          <div className="mt-10 rounded-2xl border border-red-300 bg-red-50 p-5 text-red-800">
            {error}
          </div>
        ) : null}
        {!data && !error ? (
          <div className="mt-12 grid grid-cols-2 gap-4 md:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-64 animate-pulse rounded-3xl bg-black/5"
              />
            ))}
          </div>
        ) : null}
        {data ? (
          <>
            {/* 作品在前：探索页第一眼该看到「东西」，不是「目录」 */}
            <section className="mt-16">
              <div className="mb-6 flex items-end justify-between">
                <div>
                  <p className="text-sm text-black/45">
                    {data.counts.works} {t("件公开作品")}
                  </p>
                  <h2 className="text-2xl font-semibold">{t("创作者作品")}</h2>
                </div>
                <Link
                  href="/profile"
                  className="text-sm underline underline-offset-4"
                >
                  {t("我也要发布")}
                </Link>
              </div>
              {data.works.length ? (
                <div className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
                  {data.works.map((work) => (
                    <article
                      key={work.id}
                      className="mb-4 break-inside-avoid overflow-hidden rounded-[24px] bg-white"
                    >
                      <button
                        type="button"
                        onClick={() => setLightbox(work.imageUrl)}
                        className="block w-full cursor-zoom-in"
                        aria-label={`${t("查看作品")}：${work.title}`}
                      >
                        <img
                          src={work.imageUrl}
                          alt={t(work.title)}
                          className="h-auto w-full object-cover"
                        />
                      </button>
                      <div className="p-4">
                        <h3 className="font-semibold">{t(work.title)}</h3>
                        {work.description ? (
                          <p className="mt-1 text-sm text-black/55">
                            {t(work.description)}
                          </p>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="rounded-[28px] border border-dashed border-black/20 p-10 text-center">
                  <p className="text-black/50">{t("还没有公开作品")}</p>
                  <Link
                    href="/profile"
                    className="mt-5 inline-block rounded-full bg-[#191a17] px-5 py-2 text-sm text-white"
                  >
                    {t("发布我的第一件作品")}
                  </Link>
                </div>
              )}
            </section>

            {/* 技能：点卡片就地预览，想深入再进技能页 */}
            <section className="mt-20">
              <div className="mb-6 flex items-end justify-between">
                <div>
                  <p className="text-sm text-black/45">
                    {data.counts.skills} {t("个公开技能")}
                  </p>
                  <h2 className="text-2xl font-semibold">
                    {t("任务技能案例")}
                  </h2>
                </div>
                <Link
                  href="/skills"
                  className="text-sm underline underline-offset-4"
                >
                  {t("查看全部")}
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.skills.map((skill) => {
                  const examples = Array.isArray(skill.metadata.examples)
                    ? skill.metadata.examples.filter(
                        (v): v is string => typeof v === "string",
                      )
                    : [];
                  return (
                    <article
                      key={skill.id}
                      className="flex min-h-64 flex-col rounded-[28px] border border-black/10 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,.05),0_18px_40px_-28px_rgba(0,0,0,.25)]"
                    >
                      <div className="flex justify-between text-xs uppercase tracking-wider text-black/45">
                        <span>{t(skill.category)}</span>
                        <span>{skill.author}</span>
                      </div>
                      <h3 className="mt-8 text-2xl font-semibold">
                        {t(skill.name)}
                      </h3>
                      <p className="mt-3 line-clamp-3 text-sm leading-6 text-black/60">
                        {t(skill.description)}
                      </p>
                      {examples[0] ? (
                        <p className="mt-4 rounded-xl bg-[#eff1df] p-3 text-sm">
                          {t("案例")}：{t(examples[0])}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setPreviewSkill(skill)}
                        className="mt-auto self-start pt-5 text-left text-sm font-semibold"
                      >
                        {t("了解这个技能")} →
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        ) : null}
      </div>

      {previewSkill ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <dialog
            open
            aria-label={t(previewSkill.name)}
            className="m-0 max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-[28px] border-0 bg-white p-7 text-left shadow-2xl"
          >
            <div className="flex justify-between text-xs uppercase tracking-wider text-black/45">
              <span>{t(previewSkill.category)}</span>
              <button
                type="button"
                onClick={() => setPreviewSkill(null)}
                className="text-sm normal-case tracking-normal text-black/50 hover:text-black"
              >
                {t("关闭")}
              </button>
            </div>
            <h2 className="mt-4 text-3xl font-semibold">
              {t(previewSkill.name)}
            </h2>
            <p className="mt-1 text-sm text-black/45">{previewSkill.author}</p>
            <p className="mt-5 text-base leading-7 text-black/70">
              {t(previewSkill.description)}
            </p>
            {Array.isArray(previewSkill.metadata.examples) &&
            previewSkill.metadata.examples.length ? (
              <div className="mt-6">
                <p className="text-xs uppercase tracking-wider text-black/45">
                  {t("案例")}
                </p>
                <ul className="mt-2 space-y-2">
                  {previewSkill.metadata.examples
                    .filter((v): v is string => typeof v === "string")
                    .map((example) => (
                      <li
                        key={example}
                        className="rounded-xl bg-[#f2f3ea] px-4 py-3 text-sm"
                      >
                        {t(example)}
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href={`/skills?skill=${previewSkill.id}`}
                className="rounded-full bg-[#191a17] px-5 py-2 text-sm text-white"
              >
                {t("在技能页打开")}
              </Link>
              <button
                type="button"
                onClick={() => setPreviewSkill(null)}
                className="rounded-full border border-black/15 px-5 py-2 text-sm"
              >
                {t("关闭")}
              </button>
            </div>
          </dialog>
        </div>
      ) : null}

      {lightbox ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-6">
          <button
            type="button"
            aria-label={t("关闭")}
            onClick={() => setLightbox(null)}
            className="absolute inset-0 cursor-zoom-out"
          />
          <img
            src={lightbox}
            alt=""
            className="relative max-h-full max-w-full rounded-xl object-contain"
          />
        </div>
      ) : null}
    </main>
  );
}
