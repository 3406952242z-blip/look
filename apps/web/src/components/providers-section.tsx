"use client";

/**
 * ProvidersSection — P0 设置页「模型服务」可视化
 *
 * 只读状态面板：每个 provider 一张卡片，显示是否已配置、base URL、
 * 脱敏 key、可用模型数。密钥本身只存 .env.local（自用部署约束），
 * 这里绝不回显完整 key。
 */

import { useLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";

import { type ProviderStatus, fetchProviderStatus } from "@/lib/server-api";

export function ProvidersSection() {
  const { t } = useLocale();
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchProviderStatus()
      .then((r) => setProviders(r.providers))
      .catch((e) => setError(e instanceof Error ? e.message : "加载失败"));
  }, []);

  if (error) {
    return (
      <div className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {error}
      </div>
    );
  }

  if (!providers) {
    return <div className="text-sm text-muted-foreground">{t("加载中…")}</div>;
  }

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        {t("密钥只保存在本机")}{" "}
        <code className="rounded bg-muted px-1">.env.local</code>{" "}
        中，不会进入数据库或 git。改完 .env.local 后重启{" "}
        <code className="rounded bg-muted px-1">pnpm dev</code> {t("生效。")}
      </p>

      <div className="space-y-3">
        {providers.map((p) => (
          <div
            key={p.id}
            className={`rounded-xl border-[0.5px] p-3 ${
              p.configured
                ? "border-accent/40 bg-accent/5"
                : p.reserved
                  ? "border-dashed border-border bg-muted/30"
                  : "border-border bg-card"
            }`}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {p.name}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  p.configured
                    ? "bg-accent/15 text-accent-foreground"
                    : p.reserved
                      ? "bg-muted text-muted-foreground"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {p.configured
                  ? "✓ 已配置"
                  : p.reserved
                    ? "预留接入位"
                    : "未配置"}
              </span>
            </div>

            <div className="mb-1 text-xs text-muted-foreground">{p.role}</div>

            <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-muted-foreground">
              {p.baseUrl && <span>endpoint: {p.baseUrl}</span>}
              {p.keyHint && <span>key: {p.keyHint}</span>}
              {p.modelCount > 0 && <span>模型目录: {p.modelCount} 个</span>}
            </div>

            <div className="mt-1 text-[11px] text-muted-foreground/70">
              配置项: {p.envVars}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
