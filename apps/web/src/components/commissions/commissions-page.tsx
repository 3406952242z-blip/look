"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "../../lib/auth-context";
import {
  createCommission,
  deleteCommission,
  fetchCommissions,
  runCommission,
  updateCommission,
  type Commission,
  type CommissionCadence,
} from "../../lib/commissions-api";

/**
 * 设计委托：一个提示词 + 一个节奏，到点自动出图。
 * The interesting states are all failures — paused, errored, never run — so each card
 * says what happened last rather than only showing the pretty result.
 */

const CADENCE_LABEL: Record<CommissionCadence, string> = { daily: "每天", weekly: "每周" };

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  const now = Date.now();
  const diffHours = Math.round((date.getTime() - now) / 3_600_000);
  if (Math.abs(diffHours) < 24) {
    return diffHours <= 0 ? "即将执行" : `${diffHours} 小时后`;
  }
  return `${Math.round(diffHours / 24)} 天后`;
}

export function CommissionsPage() {
  const { session } = useAuth();
  const tokenRef = useRef(session?.access_token);
  tokenRef.current = session?.access_token;

  const [items, setItems] = useState<Commission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "",
    prompt: "",
    cadence: "weekly" as CommissionCadence,
    aspectRatio: "1:1",
  });

  const load = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    try {
      setItems(await fetchCommissions(token));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取委托失败");
    } finally {
      setLoading(false);
    }
  }, []);

  // Depend on the token, not just on `load`: the first render has no session, load()
  // returns early, and a one-shot effect would leave the page reading "读取中…" forever.
  const accessToken = session?.access_token;
  useEffect(() => {
    if (!accessToken) return;
    void load();
  }, [accessToken, load]);

  const handleCreate = useCallback(async () => {
    const token = tokenRef.current;
    if (!token || form.name.trim().length === 0 || form.prompt.trim().length < 4) return;
    setCreating(false);
    try {
      await createCommission(token, {
        name: form.name.trim(),
        prompt: form.prompt.trim(),
        cadence: form.cadence,
        aspectRatio: form.aspectRatio,
      });
      setForm({ name: "", prompt: "", cadence: "weekly", aspectRatio: "1:1" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败");
    }
  }, [form, load]);

  const handleRun = useCallback(
    async (id: string) => {
      const token = tokenRef.current;
      if (!token) return;
      setBusyId(id);
      setError(null);
      try {
        await runCommission(token, id);
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "执行失败");
      } finally {
        setBusyId(null);
      }
    },
    [load],
  );

  const handleToggle = useCallback(
    async (item: Commission) => {
      const token = tokenRef.current;
      if (!token) return;
      setBusyId(item.id);
      try {
        await updateCommission(token, item.id, { enabled: !item.enabled });
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "更新失败");
      } finally {
        setBusyId(null);
      }
    },
    [load],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const token = tokenRef.current;
      if (!token) return;
      setBusyId(id);
      try {
        await deleteCommission(token, id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "删除失败");
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-6 md:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">设计委托</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            写一次提示词，按节奏自动出图。到点由后台执行，结果留在卡片上。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90"
        >
          {creating ? "取消" : "新建委托"}
        </button>
      </header>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {creating && (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">名称</span>
              <input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="每周品牌海报"
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">节奏</span>
              <select
                value={form.cadence}
                onChange={(e) =>
                  setForm((f) => ({ ...f, cadence: e.target.value as CommissionCadence }))
                }
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              >
                <option value="daily">每天</option>
                <option value="weekly">每周</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-[11px] text-muted-foreground">提示词</span>
              <textarea
                value={form.prompt}
                onChange={(e) => setForm((f) => ({ ...f, prompt: e.target.value }))}
                rows={3}
                placeholder="极简品牌海报，大量留白，单一几何主视觉，深色背景金色线条"
                className="resize-none rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">画幅</span>
              <select
                value={form.aspectRatio}
                onChange={(e) => setForm((f) => ({ ...f, aspectRatio: e.target.value }))}
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              >
                {["1:1", "4:5", "3:4", "16:9"].map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={handleCreate}
              disabled={form.name.trim().length === 0 || form.prompt.trim().length < 4}
              className="rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background disabled:opacity-40"
            >
              创建
            </button>
          </div>
        </section>
      )}

      {loading ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">读取中…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[13px] text-foreground">还没有委托</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            适合固定产出的物料：每周社媒图、每月节气海报、每天上新图。
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="relative aspect-square w-full bg-muted">
                {item.lastImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.lastImageUrl}
                    alt={item.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[12px] text-muted-foreground">
                    还没有产出
                  </span>
                )}
                {!item.enabled && (
                  <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">
                    已暂停
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[13px] font-semibold text-foreground">{item.name}</h2>
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                    {CADENCE_LABEL[item.cadence]} · {item.aspectRatio}
                  </span>
                </div>
                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {item.prompt}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {item.enabled ? `下次 ${formatDate(item.nextRunAt)}` : "已暂停"}
                  {item.runCount > 0 ? ` · 已出 ${item.runCount} 张` : ""}
                </p>
                {item.lastError && (
                  <p className="line-clamp-2 text-[11px] text-red-600 dark:text-red-400">
                    上次失败：{item.lastError}
                  </p>
                )}
                <div className="mt-auto flex items-center gap-1.5 pt-2">
                  <button
                    type="button"
                    onClick={() => handleRun(item.id)}
                    disabled={busyId === item.id}
                    className="rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background disabled:opacity-50"
                  >
                    {busyId === item.id ? "执行中…" : "立即执行"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggle(item)}
                    disabled={busyId === item.id}
                    className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    {item.enabled ? "暂停" : "启用"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    disabled={busyId === item.id}
                    className="ml-auto rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:text-red-500 disabled:opacity-50"
                  >
                    删除
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}