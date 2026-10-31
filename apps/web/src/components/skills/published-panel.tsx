"use client";

import { useCallback, useEffect, useState } from "react";

import { getServerBaseUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";

type PublishedSkill = {
  id: string;
  name: string;
  description: string;
  author: string;
  category: string;
  installCount: number;
  installed: boolean;
  ownedByMe: boolean;
};

type MySkill = {
  id: string;
  name: string;
  description?: string;
  isPublic?: boolean;
};

/**
 * 本站技能市场。
 *
 * 与旁边那个 skills.sh 市场并列，而不是替代：那边是外部开源包，这边是团队自己做的技能。
 * 装完都落到 workspace_skills，所以 agent 那边看到的是同一套东西。
 */
export function PublishedPanel({
  accessToken,
  onInstalled,
}: {
  accessToken: () => string | undefined;
  onInstalled?: (skillIds: string[]) => void;
}) {
  const { t } = useLocale();
  const [skills, setSkills] = useState<PublishedSkill[]>([]);
  const [mine, setMine] = useState<MySkill[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = accessToken();
    if (!token) return;
    setLoading(true);
    try {
      const [publishedRes, mineRes] = await Promise.all([
        fetch(`${getServerBaseUrl()}/api/skills/published`, {
          headers: { authorization: `Bearer ${token}` },
        }),
        fetch(`${getServerBaseUrl()}/api/skills`, {
          headers: { authorization: `Bearer ${token}` },
        }),
      ]);
      if (publishedRes.ok) {
        const body = (await publishedRes.json()) as {
          skills?: PublishedSkill[];
        };
        setSkills(body.skills ?? []);
      }
      if (mineRes.ok) {
        const body = (await mineRes.json()) as { skills?: MySkill[] };
        setMine(body.skills ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const install = async (id: string) => {
    const token = accessToken();
    if (!token) return;
    setBusyId(id);
    try {
      const response = await fetch(
        `${getServerBaseUrl()}/api/skills/published/${id}/install`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        },
      );
      const body = (await response.json()) as {
        installCount?: number;
        message?: string;
      };
      if (!response.ok) {
        setNotice(body.message ?? t("安装失败"));
      } else {
        setNotice(t("已加入你的技能列表"));
        onInstalled?.([id]);
        await load();
      }
    } finally {
      setBusyId(null);
    }
  };

  const publish = async (id: string, publish: boolean) => {
    const token = accessToken();
    if (!token) return;
    setBusyId(id);
    try {
      const response = await fetch(
        `${getServerBaseUrl()}/api/skills/${id}/${publish ? "publish" : "unpublish"}`,
        { method: "POST", headers: { authorization: `Bearer ${token}` } },
      );
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        setNotice(body.message ?? t("操作失败"));
      } else {
        setNotice(publish ? t("已发布到本站市场") : t("已从市场下架"));
        await load();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card/60 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("本站市场")}</h3>
        <span className="text-xs text-muted-foreground">
          {t("工作区里做出来的技能，可以直接给别人装")}
        </span>
      </div>

      {notice ? (
        <p className="rounded-lg bg-accent/10 px-3 py-2 text-xs text-foreground/80">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p className="text-xs text-muted-foreground">{t("加载中…")}</p>
      ) : skills.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("还没有人发布技能。下面「我的技能」里可以发布你写的那份。")}
        </p>
      ) : (
        <ul className="space-y-2">
          {skills.map((skill) => (
            <li
              key={skill.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{skill.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {skill.description || skill.category} · {t("安装")}{" "}
                  {skill.installCount}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  skill.ownedByMe || busyId === skill.id || skill.installed
                }
                onClick={() => void install(skill.id)}
                className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-medium disabled:opacity-50"
              >
                {skill.ownedByMe
                  ? t("你发布的")
                  : skill.installed
                    ? t("已安装")
                    : busyId === skill.id
                      ? t("安装中…")
                      : t("安装")}
              </button>
            </li>
          ))}
        </ul>
      )}

      {mine.length > 0 ? (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <p className="text-xs font-medium text-muted-foreground">
            {t("我的技能")}
          </p>
          <ul className="space-y-2">
            {mine.map((skill) => {
              const isPublished = skills.some(
                (item) => item.id === skill.id && item.ownedByMe,
              );
              return (
                <li
                  key={skill.id}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="truncate text-[11px]">{skill.name}</span>
                  <button
                    type="button"
                    disabled={busyId === skill.id}
                    onClick={() => void publish(skill.id, !isPublished)}
                    className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] disabled:opacity-50"
                  >
                    {isPublished ? t("下架") : t("发布到市场")}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
