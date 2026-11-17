"use client";

import { getServerBaseUrl } from "@/lib/env";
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
  const [probeUrl, setProbeUrl] = useState("");
  const [probe, setProbe] = useState<null | { title: string; description: string; imageUrl?: string; prompt: string; thin: boolean }>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState("");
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
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
            {t("研究连接器")}
          </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("保存公开网页、Notion 公开页或飞书公开文档链接，供设计调研使用。")}
        </p>
      </div>

      <section className="space-y-3 rounded-xl border p-4">
        <div>
          <h2 className="text-sm font-medium">{t("快速抓取一个页面")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("粘一条公开链接，先把它的标题、描述和主图读出来，再决定要不要存成连接器。")}
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={probeUrl}
            onChange={(e) => setProbeUrl(e.target.value)}
            placeholder="https://www.behance.net/..."
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={probing || !probeUrl}
            onClick={async () => {
              setProbing(true); setProbeError(""); setProbe(null);
              try {
                const response = await fetch(`${getServerBaseUrl()}/api/inspiration/extract`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ url: probeUrl }),
                });
                if (!response.ok) throw new Error(t("抓取失败"));
                const data = await response.json();
                setProbe(data);
              } catch (error) {
                setProbeError(error instanceof Error ? error.message : t("抓取失败"));
              } finally {
                setProbing(false);
              }
            }}
            className="shrink-0 rounded-md border px-3 py-2 text-sm disabled:opacity-50"
          >
            {probing ? t("抓取中…") : t("抓取")}
          </button>
        </div>
        {probeError && <p className="text-xs text-destructive">{probeError}</p>}
        {probe && (
          <div className="space-y-2 rounded-lg bg-muted/40 p-3">
            <p className="text-sm font-medium">{probe.title || t("未命名页面")}</p>
            <p className="text-xs text-muted-foreground">{probe.description || t("这个页面没声明描述。")}</p>
            <p className="whitespace-pre-wrap text-xs leading-5 text-foreground/80">{probe.prompt}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await createConnector(token, { name: probe.title || probeUrl, url: probeUrl, kind: "web" });
                    setProbe(null); setProbeUrl(""); await load();
                  } catch (error) {
                    setProbeError(error instanceof Error ? error.message : t("添加失败"));
                  }
                }}
                className="rounded-md border px-3 py-1.5 text-xs"
              >
                {t("存成连接器")}
              </button>
              <button
                type="button"
                onClick={() => { void navigator.clipboard.writeText(probe.prompt); }}
                className="rounded-md border px-3 py-1.5 text-xs"
              >
                {t("复制提示词")}
              </button>
            </div>
          </div>
        )}
      </section>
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
