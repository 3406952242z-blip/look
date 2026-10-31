"use client";

import { useAuth } from "@/lib/auth-context";
import {
  captureInspiration,
  createWork,
  deleteWork,
  fetchCommunityProfile,
  fetchInspirations,
  fetchWorks,
  updateCommunityProfile,
} from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";
import type {
  CommunityProfile,
  InspirationItem,
  PublicWork,
} from "@loomic/shared";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function ProfilePage() {
  const { t } = useLocale();
  const { session, loading } = useAuth();
  const token = session?.access_token;
  const [profile, setProfile] = useState<CommunityProfile | null>(null);
  const [works, setWorks] = useState<PublicWork[]>([]);
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!loading && !token) location.href = "/login?next=/profile";
    if (token)
      Promise.all([
        fetchCommunityProfile(token),
        fetchWorks(token),
        fetchInspirations(token),
      ])
        .then(([p, w, i]) => {
          setProfile(p.profile);
          setWorks(w.works);
          setItems(i.items);
        })
        .catch((e) => setMessage(e.message));
  }, [loading, token]);
  if (!profile)
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f3ec] text-black/50">
        {message || "正在加载个人主页…"}
      </main>
    );
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setMessage("");
    try {
      const fd = new FormData(event.currentTarget);
      const result = await updateCommunityProfile(token, {
        displayName: String(fd.get("displayName")),
        bio: String(fd.get("bio")),
        avatarUrl: String(fd.get("avatarUrl")) || null,
        publicSlug: String(fd.get("publicSlug")) || null,
        isPublic: fd.get("isPublic") === "on",
      });
      setProfile(result.profile);
      setMessage("个人资料已保存。");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };
  const addWork = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    try {
      const fd = new FormData(event.currentTarget);
      const result = await createWork(token, {
        title: String(fd.get("title")),
        imageUrl: String(fd.get("imageUrl")),
        description: String(fd.get("description")),
      });
      setWorks([result.work, ...works]);
      event.currentTarget.reset();
      setMessage("作品已发布。");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "发布失败");
    } finally {
      setBusy(false);
    }
  };
  const collect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setMessage("");
    try {
      const fd = new FormData(event.currentTarget);
      const result = await captureInspiration(token, String(fd.get("url")));
      setItems([result.item, ...items]);
      event.currentTarget.reset();
      setMessage("灵感已采集并保存。");
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "该链接无法访问，未保存任何内容。",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="min-h-screen bg-[#f5f3ec] text-[#191a17]">
      <div className="mx-auto max-w-[1280px] px-5 py-10 sm:px-8">
        <div className="flex items-center justify-between">
          <Link href="/explore" className="text-sm">
            ← Explore
          </Link>
          {profile.isPublic && profile.publicSlug ? (
            <Link
              href={`/u/${profile.publicSlug}`}
              className="rounded-full bg-black px-4 py-2 text-sm text-white"
            >
              {t("查看公开主页")}
            </Link>
          ) : null}
        </div>
        <h1 className="mt-10 text-4xl font-semibold tracking-[-.04em]">
          {t("个人主页与灵感")}
        </h1>
        {message ? (
          <p className="mt-4 rounded-xl bg-white p-3 text-sm">{message}</p>
        ) : null}
        <div className="mt-10 grid gap-6 lg:grid-cols-[.85fr_1.15fr]">
          <section className="rounded-[28px] bg-white p-6">
            <h2 className="text-xl font-semibold">{t("个人资料")}</h2>
            <form onSubmit={save} className="mt-6 space-y-4">
              <Field
                label={t("显示名称")}
                name="displayName"
                defaultValue={profile.displayName}
              />
              <Field
                label={t("头像 URL")}
                name="avatarUrl"
                defaultValue={profile.avatarUrl ?? ""}
              />
              <Field
                label={t("公开地址")}
                name="publicSlug"
                defaultValue={profile.publicSlug ?? ""}
                hint="3–40 位小写字母、数字或连字符"
              />
              <label className="block text-sm">
                {t("简介")}
                <textarea
                  name="bio"
                  defaultValue={profile.bio}
                  className="mt-2 min-h-28 w-full rounded-xl border border-black/15 px-3 py-2"
                />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  name="isPublic"
                  defaultChecked={profile.isPublic}
                />
                {t("公开我的主页和公开作品")}
              </label>
              <button
                type="button"
                disabled={busy}
                className="min-h-11 rounded-full bg-black px-5 text-sm text-white"
              >
                {t("保存资料")}
              </button>
            </form>
          </section>
          <section className="rounded-[28px] bg-[#24251f] p-6 text-white">
            <p className="text-xs uppercase tracking-[.2em] text-white/50">
              Capture
            </p>
            <h2 className="mt-2 text-2xl font-semibold">{t("灵感采集")}</h2>
            <p className="mt-2 text-sm leading-6 text-white/60">
              {t(
                "粘贴公开图片或网页 URL。服务端会真实访问并提取标题/图片；打不开就明确失败，不会生成占位数据。",
              )}
            </p>
            <form
              onSubmit={collect}
              className="mt-6 flex flex-col gap-3 sm:flex-row"
            >
              <input
                required
                name="url"
                type="url"
                placeholder="https://…"
                className="min-h-12 flex-1 rounded-xl bg-white px-4 text-black"
              />
              <button
                type="button"
                disabled={busy}
                className="min-h-12 rounded-xl bg-[#c9e545] px-5 font-semibold text-black"
              >
                {t("采集链接")}
              </button>
            </form>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {items.slice(0, 6).map((item) => (
                <a
                  key={item.id}
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl bg-white/10 p-3"
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt=""
                      className="mb-3 h-28 w-full rounded-lg object-cover"
                    />
                  ) : null}
                  <p className="line-clamp-2 text-sm font-medium">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs text-white/45">
                    {item.sourceKind}
                  </p>
                </a>
              ))}
            </div>
          </section>
        </div>
        <section className="mt-6 rounded-[28px] bg-white p-6">
          <h2 className="text-xl font-semibold">{t("公开作品")}</h2>
          <form
            onSubmit={addWork}
            className="mt-5 grid gap-3 md:grid-cols-[1fr_1.5fr_1.5fr_auto]"
          >
            <input
              required
              name="title"
              placeholder={t("作品标题")}
              className="min-h-11 rounded-xl border border-black/15 px-3"
            />
            <input
              required
              name="imageUrl"
              type="url"
              placeholder={t("公开图片 URL")}
              className="min-h-11 rounded-xl border border-black/15 px-3"
            />
            <input
              name="description"
              placeholder={t("一句说明（可选）")}
              className="min-h-11 rounded-xl border border-black/15 px-3"
            />
            <button
              type="button"
              disabled={busy}
              className="min-h-11 rounded-xl bg-black px-5 text-white"
            >
              {t("发布作品")}
            </button>
          </form>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {works.map((work) => (
              <article
                key={work.id}
                className="overflow-hidden rounded-2xl border border-black/10"
              >
                <img
                  src={work.imageUrl}
                  alt={work.title}
                  className="h-48 w-full object-cover"
                />
                <div className="flex items-start justify-between gap-3 p-4">
                  <div>
                    <h3 className="font-semibold">{work.title}</h3>
                    <p className="mt-1 text-sm text-black/50">
                      {work.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!token) return;
                      await deleteWork(token, work.id);
                      setWorks(works.filter((x) => x.id !== work.id));
                    }}
                    className="text-xs text-red-700"
                  >
                    {t("删除")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
function Field({
  label,
  name,
  defaultValue,
  hint,
}: { label: string; name: string; defaultValue: string; hint?: string }) {
  return (
    <label className="block text-sm">
      {label}
      <input
        name={name}
        defaultValue={defaultValue}
        className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3"
      />
      {hint ? (
        <span className="mt-1 block text-xs text-black/45">{hint}</span>
      ) : null}
    </label>
  );
}
