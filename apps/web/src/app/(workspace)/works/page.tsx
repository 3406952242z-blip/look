"use client";

import type { PublicWork } from "@loomic/shared";
import { Images, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { LoadingScreen } from "@/components/loading-screen";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { deleteWork, fetchWorks } from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";

export default function WorksPage() {
  const { session } = useAuth();
  const { t } = useLocale();

  const [works, setWorks] = useState<PublicWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // token 刷新不该让整页重新拉一遍
  const tokenRef = useRef(session?.access_token);
  tokenRef.current = session?.access_token;

  const load = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const { works: rows } = await fetchWorks(token);
      setWorks(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("加载失败"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (work: PublicWork) => {
    const token = tokenRef.current;
    if (!token || deletingId) return;
    // 作品集里的东西删了就没了，先问一句
    if (!window.confirm(t("确定从作品集里删掉这一件？"))) return;
    setDeletingId(work.id);
    try {
      await deleteWork(token, work.id);
      setWorks((prev) => prev.filter((w) => w.id !== work.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("删除失败"));
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) return <LoadingScreen />;

  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-10">
      <header className="mb-8">
        <h1 className="text-[30px] font-semibold tracking-tight text-foreground">
          {t("作品集")}
        </h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
          {t("从画布发布的作品会集中在这里。每一件都是一张成品图，别人点开就能看到。")}
        </p>
      </header>

      {error && (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-[13px] text-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            {t("重试")}
          </Button>
        </div>
      )}

      {works.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card px-6 py-20 text-center shadow-[0_1px_2px_rgba(31,26,10,0.04),0_8px_24px_-12px_rgba(31,26,10,0.10)]">
          <span className="flex size-14 items-center justify-center rounded-full bg-brand-soft">
            <Images className="size-6 text-brand" aria-hidden="true" />
          </span>
          <p className="mt-5 text-[15px] font-medium text-foreground">
            {t("还没有作品")}
          </p>
          <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
            {t(
              "打开一张画布，点底部的「发布」就能把当前画面收进来。作品集会跟着账号走，换设备也在。",
            )}
          </p>
          <a
            href="/projects"
            className="mt-6 inline-flex h-10 items-center rounded-full bg-brand px-5 text-[13px] font-medium text-brand-foreground transition-colors hover:bg-brand/85"
          >
            {t("去选一张画布")}
          </a>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {works.map((work) => (
            <li
              key={work.id}
              className="group overflow-hidden rounded-xl border border-border bg-card transition-shadow hover:shadow-md"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
                {/* 封面来自公开桶，已经是可直接渲染的 URL */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={work.imageUrl}
                  alt={work.title}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => void handleDelete(work)}
                  disabled={deletingId === work.id}
                  aria-label={t("删除这件作品")}
                  className="absolute right-2 top-2 flex size-10 items-center justify-center rounded-full bg-background/85 text-foreground opacity-0 backdrop-blur transition-opacity hover:bg-background focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-40"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
              <div className="px-4 py-3">
                <p className="truncate text-[14px] font-medium text-foreground">
                  {work.title}
                </p>
                {work.description && (
                  <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                    {work.description}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}