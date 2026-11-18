"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useLocale } from "@/lib/i18n";
import { useAuth } from "../../lib/auth-context";
import {
  type Commission,
  type CommissionCadence,
  type CommissionRun,
  createCommission,
  deleteCommission,
  fetchCommissionRuns,
  fetchCommissions,
  runCommission,
  testCommission,
  updateCommission,
} from "../../lib/commissions-api";

/**
 * 设计委托：一个提示词 + 一个节奏，到点自动出图。
 * The interesting states are all failures — paused, errored, never run — so each card
 * says what happened last rather than only showing the pretty result.
 */

const CADENCE_LABEL: Record<CommissionCadence, string> = {
  once: "单次",
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
};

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
  const { t } = useLocale();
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
    projectId: "" as string,
  });
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [runs, setRuns] = useState<Record<string, CommissionRun[]>>({});
  const [tested, setTested] = useState<Record<string, string>>({});

  useEffect(() => {
    const t = tokenRef.current;
    if (!t) return;
    void fetch(
      `${process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? ""}/api/projects`,
      {
        headers: { authorization: `Bearer ${t}` },
      },
    )
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((body: { projects?: { id: string; name: string }[] }) =>
        setProjects(body.projects ?? []),
      )
      .catch(() => setProjects([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token]);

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
    if (
      !token ||
      form.name.trim().length === 0 ||
      form.prompt.trim().length < 4
    )
      return;
    setCreating(false);
    try {
      await createCommission(token, {
        name: form.name.trim(),
        prompt: form.prompt.trim(),
        cadence: form.cadence,
        aspectRatio: form.aspectRatio,
        projectId: form.projectId || null,
      });
      setForm({
        name: "",
        prompt: "",
        cadence: "weekly",
        aspectRatio: "1:1",
        projectId: "",
      });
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

  const handleTest = useCallback(
    async (id: string) => {
      const token = tokenRef.current;
      if (!token) return;
      setBusyId(id);
      setError(null);
      try {
        const result = await testCommission(token, id);
        setTested((prev) => ({ ...prev, [id]: result.imageUrl }));
        await loadRuns(id);
      } catch (err) {
        setError(err instanceof Error ? err.message : "试运行失败");
      } finally {
        setBusyId(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const loadRuns = useCallback(async (id: string) => {
    const token = tokenRef.current;
    if (!token) return;
    try {
      const rows = await fetchCommissionRuns(token, id);
      setRuns((prev) => ({ ...prev, [id]: rows }));
    } catch {
      // history is a nicety; the card still works without it
    }
  }, []);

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

  const handleDelete = useCallback(async (id: string) => {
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
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 md:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-foreground sm:text-[32px]">
            {t("设计委托")}
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t(
              "写一次提示词，按节奏自动出图。到点由后台执行，结果留在卡片上。",
            )}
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
              <span className="text-[11px] text-muted-foreground">
                {t("名称")}
              </span>
              <input
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder={t("每周品牌海报")}
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">
                {t("节奏")}
              </span>
              <select
                value={form.cadence}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    cadence: e.target.value as CommissionCadence,
                  }))
                }
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              >
                <option value="once">{t("单次")}</option>
                <option value="daily">{t("每天")}</option>
                <option value="weekly">{t("每周")}</option>
                <option value="monthly">{t("每月")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-[11px] text-muted-foreground">
                {t("提示词")}
              </span>
              <textarea
                value={form.prompt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, prompt: e.target.value }))
                }
                rows={3}
                placeholder={t(
                  "极简品牌海报，大量留白，单一几何主视觉，深色背景金色线条",
                )}
                className="resize-none rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">
                {t("结果存到项目（可选）")}
              </span>
              <select
                value={form.projectId}
                onChange={(e) =>
                  setForm((f) => ({ ...f, projectId: e.target.value }))
                }
                className="rounded-lg border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus:border-foreground/30"
              >
                <option value="">{t("只留在委托记录里")}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">
                {t("画幅")}
              </span>
              <select
                value={form.aspectRatio}
                onChange={(e) =>
                  setForm((f) => ({ ...f, aspectRatio: e.target.value }))
                }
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
              disabled={
                form.name.trim().length === 0 || form.prompt.trim().length < 4
              }
              className="rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background disabled:opacity-40"
            >
              {t("创建")}
            </button>
          </div>
        </section>
      )}

      {loading ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">
          {t("读取中…")}
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[13px] text-foreground">{t("还没有委托")}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {t("适合固定产出的物料：每周社媒图、每月节气海报、每天上新图。")}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
            >
              {/* overflow-hidden + 绝对定位的图：aspect-square 只是「首选项」，
                  图片固有高度会把容器撑高（实测 419 → 538），两张卡的文字行就错开了。 */}
              <div className="relative aspect-square w-full overflow-hidden bg-muted">
                {item.lastImageUrl || item.lastRun?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={(item.lastImageUrl ?? item.lastRun?.imageUrl) as string}
                    alt={item.name}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[12px] text-muted-foreground">
                    {t("还没有产出")}
                  </span>
                )}
                {!item.lastImageUrl && item.lastRun?.imageUrl && (
                  <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">
                    {t("试跑")}
                  </span>
                )}
                {!item.enabled && (
                  <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">
                    {t("已暂停")}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[13px] font-semibold text-foreground">
                    {item.name}
                  </h2>
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                    {CADENCE_LABEL[item.cadence]} · {item.aspectRatio}
                  </span>
                </div>
                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {item.prompt}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {item.enabled
                    ? `下次 ${formatDate(item.nextRunAt)}`
                    : "已暂停"}
                  {item.runCount > 0
                    ? ` · 已出 ${item.runCount} 张`
                    : item.lastRun
                      ? " · 只试跑过，没正式跑"
                      : ""}
                </p>
                {item.lastError && (
                  <p className="line-clamp-2 text-[11px] text-red-600 dark:text-red-400">
                    上次失败：{item.lastError}
                  </p>
                )}
                {tested[item.id] && (
                  <a
                    href={tested[item.id]}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-muted-foreground underline decoration-dotted"
                  >
                    {t("试运行结果已出（未进历史）")}
                  </a>
                )}
                {(runs[item.id]?.length ?? 0) > 0 && (
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {(runs[item.id] ?? []).slice(0, 4).map((run) => (
                      <li
                        key={run.id}
                        className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground"
                      >
                        <span
                          className={
                            run.status === "ok"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : run.status === "test"
                                ? "text-muted-foreground"
                                : "text-red-600 dark:text-red-400"
                          }
                        >
                          {run.status === "ok"
                            ? "成功"
                            : run.status === "test"
                              ? "试跑"
                              : "失败"}
                        </span>
                        <span>
                          {new Date(run.createdAt).toLocaleString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {run.durationMs != null && (
                          <span>{(run.durationMs / 1000).toFixed(0)}s</span>
                        )}
                        {run.status !== "test" && (
                          <span
                            className={
                              run.creditsSpent > 0
                                ? ""
                                : "text-emerald-600 dark:text-emerald-400"
                            }
                          >
                            {run.creditsSpent > 0
                              ? `${run.creditsSpent} 积分`
                              : "未扣费"}
                          </span>
                        )}
                        {run.canvasId && <span>{t("已进画布")}</span>}
                        {run.imageUrl && (
                          <a
                            href={run.imageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="underline decoration-dotted"
                          >
                            {t("看图")}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto flex items-center gap-1.5 pt-2">
                  <button
                    type="button"
                    onClick={() => handleTest(item.id)}
                    disabled={busyId === item.id}
                    className="rounded-md border border-border px-2 py-1 text-[11px] text-foreground disabled:opacity-50"
                  >
                    {busyId === item.id ? "运行中…" : "试运行"}
                  </button>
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
                    onClick={() => void loadRuns(item.id)}
                    className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    {t("记录")}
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
                    {t("删除")}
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
