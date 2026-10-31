"use client";

import type { CommunityProfile, PublicWork } from "@loomic/shared";
import Link from "next/link";
import { useEffect, useState } from "react";

import { fetchPublicProfile } from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";

export function PublicProfileView({ slug }: { slug: string }) {
  const { t } = useLocale();
  const [profile, setProfile] = useState<CommunityProfile | null>(null);
  const [works, setWorks] = useState<PublicWork[]>([]);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchPublicProfile(slug)
      .then((result) => {
        if (!alive) return;
        setProfile(result.profile);
        setWorks(result.works);
      })
      .catch(() => alive && setNotFound(true));
    return () => {
      alive = false;
    };
  }, [slug]);

  if (notFound) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f3ec] p-8 text-center text-[#191a17]">
        <div>
          <h1 className="text-2xl font-semibold">{t("找不到这个公开主页")}</h1>
          <Link href="/explore" className="mt-4 inline-block underline">
            {t("返回 Explore")}
          </Link>
        </div>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f3ec] text-black/50">
        {t("正在加载公开主页…")}
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f3ec] text-[#191a17]">
      <div className="mx-auto max-w-[1100px] px-5 py-10 sm:px-8">
        <Link href="/explore" className="text-sm">
          ← Explore
        </Link>

        <section className="mt-12 flex flex-col gap-6 rounded-[32px] bg-white p-7 sm:flex-row sm:items-center">
          <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-full bg-[#dce6a1] text-3xl font-semibold">
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                className="size-full object-cover"
              />
            ) : (
              profile.displayName.slice(0, 1).toUpperCase()
            )}
          </div>
          <div>
            <p className="text-xs uppercase tracking-[.22em] text-black/40">
              Creator profile
            </p>
            <h1 className="mt-2 text-4xl font-semibold tracking-[-.04em]">
              {profile.displayName}
            </h1>
            <p className="mt-3 max-w-2xl text-black/60">
              {profile.bio || "这个创作者还没有写简介。"}
            </p>
          </div>
        </section>

        <h2 className="mt-12 text-2xl font-semibold">
          {t("作品")}{" "}
          <span className="text-base font-normal text-black/40">
            {works.length}
          </span>
        </h2>

        {works.length ? (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {works.map((work) => (
              <article
                key={work.id}
                className="overflow-hidden rounded-[24px] bg-white"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={work.imageUrl}
                  alt={work.title}
                  className="aspect-[4/3] w-full object-cover"
                />
                <div className="p-4">
                  <h3 className="font-semibold">{work.title}</h3>
                  {work.description ? (
                    <p className="mt-1 text-sm text-black/55">
                      {work.description}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-dashed border-black/20 p-10 text-center text-black/50">
            {t("还没有公开作品。")}
          </div>
        )}
      </div>
    </main>
  );
}
