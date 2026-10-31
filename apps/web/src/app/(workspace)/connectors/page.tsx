"use client";

import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import type { ProjectConnector } from "@/lib/server-api";
import {
  createConnector,
  deleteConnector,
  fetchConnectors,
  testConnector,
} from "@/lib/server-api";
import { useCallback, useEffect, useState } from "react";

export default function ConnectorsPage() {
  const { t } = useLocale();
  const { session } = useAuth();
  const token = session?.access_token;
  const [connectors, setConnectors] = useState<ProjectConnector[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<"web" | "notion" | "feishu">("web");
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    if (token) setConnectors((await fetchConnectors(token)).connectors);
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!token) return <div className="p-8">{t("请先登录。")}</div>;
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10">
      <div>
        <h1 className="text-xl font-semibold">{t("研究连接器")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("保存公开网页、Notion 公开页或飞书公开文档链接，供设计调研使用。")}
        </p>
      </div>
      <form
        className="space-y-3 rounded-xl border p-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setMessage("");
          try {
            await createConnector(token, { name, url, kind });
            setName("");
            setUrl("");
            await load();
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "添加失败");
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("名称")}
            className="rounded-md border bg-background px-3 py-2 text-sm"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="rounded-md border bg-background px-3 py-2 text-sm"
          >
            <option value="web">{t("网页")}</option>
            <option value="notion">{t("Notion 公开页")}</option>
            <option value="feishu">{t("飞书公开文档")}</option>
          </select>
        </div>
        <input
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          className="w-full rounded-md border bg-background px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {t("添加连接器")}
        </button>
        {message && <p className="text-sm text-destructive">{message}</p>}
      </form>
      <div className="space-y-3">
        {connectors.map((connector) => (
          <div
            key={connector.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
          >
            <div className="min-w-0">
              <p className="font-medium">{connector.name}</p>
              <a
                className="block max-w-[32rem] truncate text-sm text-muted-foreground underline"
                href={connector.url}
                target="_blank"
                rel="noreferrer"
              >
                {connector.url}
              </a>
              <span className="text-xs text-muted-foreground">
                {connector.kind}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md border px-3 py-1.5 text-sm"
                onClick={async () => {
                  const result = await testConnector(token, connector.id);
                  setMessage(
                    result.ok
                      ? `${connector.name} 可访问${result.title ? `：${result.title}` : ""}`
                      : `${connector.name} 不可访问：${result.error ?? "未知错误"}`,
                  );
                }}
              >
                {t("测试")}
              </button>
              <button
                type="button"
                className="rounded-md border px-3 py-1.5 text-sm text-destructive"
                onClick={async () => {
                  await deleteConnector(token, connector.id);
                  await load();
                }}
              >
                {t("删除")}
              </button>
            </div>
          </div>
        ))}
        {connectors.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("暂无连接器。")}</p>
        )}
      </div>
    </main>
  );
}
