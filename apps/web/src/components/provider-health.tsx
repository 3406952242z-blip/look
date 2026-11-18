"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { getServerBaseUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";

/**
 * 模型接口体检。
 *
 * 供应商 key 过期时，可用模型列表还是会把模型标成「可用」——用户点生成失败，
 * 看起来像产品坏了。这里直连每个已配置供应商打一次轻量请求，把「刚才真的
 * 通没通」摆在设置页里，并且可以手动重查。
 */

type ProviderStatus = {
  id: string;
  label: string;
  state: "ok" | "invalid_key" | "not_configured" | "unverified" | "unreachable";
  detail: string;
  /** 这个 key 去哪拿 —— 未配置时直接摆在界面上，别让用户自己去猜 */
  hint?: string;
  checkedAt: string;
};

const STATE_STYLE: Record<ProviderStatus["state"], { dot: string; text: string }> = {
  ok: { dot: "bg-emerald-500", text: "text-foreground" },
  invalid_key: { dot: "bg-red-500", text: "text-foreground" },
  unreachable: { dot: "bg-amber-500", text: "text-foreground" },
  unverified: { dot: "bg-sky-500", text: "text-foreground" },
  not_configured: { dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
};

export function ProviderHealth() {
  const { t } = useLocale();
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `${getServerBaseUrl()}/api/provider-health${refresh ? "?refresh=1" : ""}`,
      );
      if (!response.ok) {
        setError(`${t("体检失败")}（${response.status}）`);
        return;
      }
      const body = (await response.json()) as { providers: ProviderStatus[] };
      setProviders(body.providers);
    } catch {
      setError(t("连不上本地服务，重开一次应用再试。"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <section className="mb-8 rounded-[14px] border border-border bg-card p-5">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{t("模型接口体检")}</h2>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-3 text-[12px] text-foreground/70 transition-colors hover:border-foreground/30 disabled:opacity-40"
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          {t("重新检查")}
        </button>
      </div>
      <p className="mb-4 text-xs leading-5 text-muted-foreground">
        {t("每个已配置的供应商都会真的打一次请求：key 过期会在这里显形，不用等生成失败才发现。")}
      </p>

      {error ? <p className="text-[13px] text-destructive">{error}</p> : null}

      {providers ? (
        <ul className="divide-y divide-border">
          {providers.map((p) => {
            const style = STATE_STYLE[p.state];
            return (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`size-1.5 shrink-0 rounded-full ${style.dot}`} />
                  <span className={`truncate text-[13px] ${style.text}`}>{p.label}</span>
                </span>
                <span className="shrink-0 text-[12px] text-muted-foreground">
                  {p.state === "ok"
                    ? t("正常")
                    : p.state === "invalid_key"
                      ? t("key 失效")
                      : p.state === "not_configured"
                        ? t("未配置")
                        : p.state === "unverified"
                          ? t("已配置未验证")
                          : t("连不上")}
                  {p.detail ? ` · ${p.detail}` : ""}
                  {p.state === "not_configured" && p.hint ? ` · ${p.hint}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : loading ? (
        <p className="text-[13px] text-muted-foreground">{t("检查中…")}</p>
      ) : null}
    </section>
  );
}