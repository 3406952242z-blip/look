"use client";

import { useCallback, useEffect, useState } from "react";

import { useLocale } from "@/lib/i18n";
import { useAuth } from "../../lib/auth-context";
import {
  type Memory,
  type MemoryKind,
  createMemory,
  deleteMemory,
  fetchMemories,
  updateMemory,
} from "../../lib/memories-api";

/**
 * 记忆：Arti 记的是"你这个人"，这里记的也是。
 * 每条都能读、能改、能关、能删 —— 记忆只要不能被用户改，就不该存在。
 */

const KINDS: {
  kind: MemoryKind;
  label: string;
  hint: string;
  placeholder: string;
}[] = [
  {
    kind: "background",
    label: "背景",
    hint: "你是谁、做什么、处在什么阶段",
    placeholder: "视觉传达设计大三在读，兼职做 Logo 接单",
  },
  {
    kind: "aesthetic",
    label: "审美偏好",
    hint: "你喜欢什么、反感什么，用你自己的话说",
    placeholder: "偏好极简扁平，反感霓虹光效和金属质感",
  },
  {
    kind: "collab",
    label: "协作方式",
    hint: "希望被怎样对待",
    placeholder: "先给三个方向再动手，不要长篇解释，结论先行",
  },
  {
    kind: "asset",
    label: "常用素材",
    hint: "反复用到的东西",
    placeholder: "接单固定用思源宋体做标题，交付固定 PNG+JPG+SVG",
  },
];

export function MemoriesPage() {
  const { t } = useLocale();
  const { session } = useAuth();
  const token = session?.access_token;

  const [items, setItems] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ kind: MemoryKind; content: string }>({
    kind: "aesthetic",
    content: "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    content: string;
  } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setItems(await fetchMemories(token));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取记忆失败");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void load();
  }, [token, load]);

  const handleAdd = useCallback(async () => {
    if (!token || draft.content.trim().length < 2) return;
    setBusy("new");
    try {
      await createMemory(token, {
        kind: draft.kind,
        content: draft.content.trim(),
      });
      setDraft({ kind: draft.kind, content: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(null);
    }
  }, [token, draft, load]);

  const handleToggle = useCallback(
    async (item: Memory) => {
      if (!token) return;
      setBusy(item.id);
      try {
        await updateMemory(token, item.id, { enabled: !item.enabled });
        setItems((prev) =>
          prev.map((row) =>
            row.id === item.id ? { ...row, enabled: !row.enabled } : row,
          ),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "更新失败");
      } finally {
        setBusy(null);
      }
    },
    [token],
  );

  const handleSaveEdit = useCallback(async () => {
    if (!token || !editing || editing.content.trim().length < 2) return;
    setBusy(editing.id);
    try {
      const updated = await updateMemory(token, editing.id, {
        content: editing.content.trim(),
      });
      setItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
    } finally {
      setBusy(null);
    }
  }, [token, editing]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (!token) return;
      setBusy(id);
      try {
        await deleteMemory(token, id);
        setItems((prev) => prev.filter((row) => row.id !== id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "删除失败");
      } finally {
        setBusy(null);
      }
    },
    [token],
  );

  const activeKind = KINDS.find((k) => k.kind === draft.kind) ?? KINDS[0]!;

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-8 px-6 py-10 md:px-10">
      <header>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px] text-foreground">{t("记忆")}</h1>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-7 text-muted-foreground">
          {t(
            "写在这里的事，每次对话都会带上，不用重复解释。随时可以改、可以关、可以删。",
          )}
        </p>
      </header>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((kind) => (
            <button
              key={kind.kind}
              type="button"
              onClick={() => setDraft((d) => ({ ...d, kind: kind.kind }))}
              className={`rounded-full px-2.5 py-1 text-[12px] transition-colors ${
                draft.kind === kind.kind
                  ? "bg-foreground text-background"
                  : "border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {kind.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {activeKind.hint}
        </p>
        <textarea
          value={draft.content}
          onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))}
          rows={2}
          placeholder={activeKind.placeholder}
          className="mt-2 w-full resize-none rounded-lg border border-border bg-transparent px-2.5 py-2 text-[13px] outline-none focus:border-foreground/30"
        />
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={handleAdd}
            disabled={busy === "new" || draft.content.trim().length < 2}
            className="rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background disabled:opacity-40"
          >
            {busy === "new" ? "保存中…" : "记住这条"}
          </button>
        </div>
      </section>

      {loading ? (
        <p className="py-8 text-center text-[13px] text-muted-foreground">
          {t("读取中…")}
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[13px] text-foreground">{t("还没有记忆")}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {t("也可以直接在对话里说「记住我喜欢极简扁平」，我会自己记上。")}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {KINDS.map((kind) => {
            const rows = items.filter((item) => item.kind === kind.kind);
            if (rows.length === 0) return null;
            return (
              <div key={kind.kind}>
                <h2 className="mb-1.5 text-[12px] font-medium text-muted-foreground">
                  {kind.label}
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {rows.map((item) => (
                    <li
                      key={item.id}
                      className={`group flex items-start gap-2 rounded-lg border px-3 py-2 ${
                        item.enabled
                          ? "border-border bg-card"
                          : "border-dashed border-border opacity-60"
                      }`}
                    >
                      {editing?.id === item.id ? (
                        <>
                          <textarea
                            value={editing.content}
                            onChange={(e) =>
                              setEditing({
                                id: item.id,
                                content: e.target.value,
                              })
                            }
                            rows={2}
                            className="flex-1 resize-none rounded-md border border-border bg-transparent px-2 py-1 text-[13px] outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleSaveEdit}
                            disabled={busy === item.id}
                            className="rounded-md bg-foreground px-2 py-1 text-[11px] text-background"
                          >
                            {t("保存")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground"
                          >
                            {t("取消")}
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="flex-1 text-[13px] leading-relaxed text-foreground">
                            {item.content}
                          </p>
                          <div className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                            {item.source === "conversation" && (
                              <span className="rounded bg-muted px-1.5 py-0.5">
                                {t("对话中记的")}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEditing({
                                  id: item.id,
                                  content: item.content,
                                })
                              }
                              className="rounded px-1.5 py-0.5 hover:text-foreground"
                            >
                              {t("改")}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggle(item)}
                              disabled={busy === item.id}
                              className="rounded px-1.5 py-0.5 hover:text-foreground"
                            >
                              {item.enabled ? "关" : "开"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              disabled={busy === item.id}
                              className="rounded px-1.5 py-0.5 hover:text-red-500"
                            >
                              {t("删")}
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
