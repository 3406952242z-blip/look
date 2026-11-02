"use client";

import { Modal } from "@/components/ui/modal";

import { useCallback, useEffect, useRef, useState } from "react";

import { getServerBaseUrl } from "@/lib/env";
import { useLocale } from "@/lib/i18n";
import {
  type CanvaDesignSummary,
  canvaConnect,
  canvaDesigns,
  canvaDisconnect,
  canvaLayerDesign,
  canvaPush,
  canvaStatus,
} from "@/lib/server-api";

/**
 * 可画（Canva）连接器面板。
 *
 * 交互刻意跟 ChatGPT 的插件一样：先"连上"，再从列表里挑一个设计，点一下就出分层 PSD。
 * 令牌只发往我们自己的服务端，落在服务端表里（前端不存），所以这里连完就忘了它。
 */
export function CanvaImportPanel({
  open,
  onClose,
  accessToken,
  canvasId,
  canvasTitle,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  accessToken: () => string | undefined;
  /** 当前画布：连上之后可以把它的分层 PSD 推进可画 */
  canvasId?: string | null;
  canvasTitle?: string | null;
  onDone?: (message: string) => void;
}) {
  const { t } = useLocale();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState("");
  const [designs, setDesigns] = useState<CanvaDesignSummary[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pushedUrl, setPushedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // accessToken 是父组件传进来的内联函数，每次渲染都是新引用。直接把它写进依赖，
  // effect 就会跟着父组件的每次渲染重跑 —— 实测 20 秒内打了 4 次 /canva/status
  // （单次 0.4–1.7 秒）。用 ref 固定住，依赖只留 open。
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;

  const refreshStatus = useCallback(async () => {
    const token = tokenRef.current();
    if (!token) return;
    try {
      const status = await canvaStatus(token);
      setConnected(status.connected);
      setExpiresAt(status.expiresAt);
    } catch {
      setConnected(false);
    }
  }, []);

  const loadDesigns = useCallback(
    async (search?: string) => {
      const token = tokenRef.current();
      if (!token) return;
      setError(null);
      setBusy("designs");
      try {
        setDesigns(await canvaDesigns(token, search));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!open) return;
    void refreshStatus();
  }, [open, refreshStatus]);

  useEffect(() => {
    if (open && connected) void loadDesigns();
  }, [open, connected, loadDesigns]);

  if (!open) return null;

  async function handleConnect() {
    const token = accessToken();
    if (!token) return;
    const pasted = tokenDraft.trim();
    if (pasted.length < 20) {
      setError("令牌看起来不对（长度太短）");
      return;
    }
    setBusy("connect");
    setError(null);
    try {
      await canvaConnect(token, { accessToken: pasted });
      setTokenDraft("");
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleDisconnect() {
    const token = accessToken();
    if (!token) return;
    setBusy("disconnect");
    try {
      await canvaDisconnect(token);
      setDesigns([]);
      await refreshStatus();
    } finally {
      setBusy(null);
    }
  }

  async function handleLayer(design: CanvaDesignSummary) {
    const token = accessToken();
    if (!token) return;
    setBusy(design.id);
    setError(null);
    try {
      const result = await canvaLayerDesign(token, design.id);
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${design.title.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 40) || "canva"}.psd`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      onDone?.(
        `已分层：${result.textLayers} 个文字层 · ${result.shapeLayers} 个形状层 · ${result.imageLayers} 个图片层`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handlePush() {
    const token = accessToken();
    if (!token || !canvasId) return;
    setBusy("push");
    setError(null);
    try {
      const result = await canvaPush(token, {
        canvasId,
        ...(canvasTitle ? { title: canvasTitle } : {}),
      });
      setPushedUrl(
        result.url ??
          (result.designId
            ? `https://www.canva.com/design/${result.designId}/edit`
            : null),
      );
      onDone?.(
        result.designId
          ? `已推到可画（${result.layers} 层），在可画里可直接改字改图`
          : "可画已接收，但没返回设计链接 —— 去可画首页看看最近的设计",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal open onClose={onClose}>
      <div className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {t("从可画导入")}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {t(
                "挑一个可画设计，直接出分层 PSD —— 文字仍是可编辑文字，不是截图",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {t("关闭")}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {connected === null && (
            <p className="text-xs text-muted-foreground">
              {t("检查连接状态…")}
            </p>
          )}

          {connected === false && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {t(
                  "还没连可画。粘贴一个 Canva 访问令牌即可（只存服务端，不留在浏览器）",
                )}
              </p>
              <input
                value={tokenDraft}
                onChange={(event) => setTokenDraft(event.target.value)}
                placeholder={t("粘贴 Canva access token")}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy === "connect"}
                  onClick={() => void handleConnect()}
                  className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50"
                >
                  {busy === "connect" ? t("连接中…") : t("连接")}
                </button>
                <a
                  href="https://www.canva.com/developers/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-muted-foreground underline"
                >
                  {t("去 Canva 开发者后台拿令牌 →")}
                </a>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t(
                  "需要的权限：design:meta:read（列设计）、design:content:read（导出）。",
                )}
              </p>
            </div>
          )}

          {connected && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void loadDesigns(query);
                  }}
                  placeholder={t("搜索设计标题")}
                  className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                />
                <button
                  type="button"
                  onClick={() => void loadDesigns(query)}
                  disabled={busy === "designs"}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground/80 disabled:opacity-50"
                >
                  {busy === "designs" ? t("加载中…") : t("搜索")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  disabled={busy === "disconnect"}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-muted-foreground"
                >
                  {t("断开")}
                </button>
              </div>
              {canvasId && (
                <div className="rounded-lg border border-border bg-background/60 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-foreground">
                        {t("把这张画布推到可画")}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {t(
                          "导成分层 PSD 后导入，可画里变成可编辑设计（客户不装 PS 也能改）",
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePush()}
                      disabled={busy !== null}
                      className="shrink-0 rounded-lg bg-foreground px-2.5 py-1.5 text-[11px] font-medium text-background disabled:opacity-50"
                    >
                      {busy === "push" ? t("推送中…") : t("推送到可画")}
                    </button>
                  </div>
                  {pushedUrl && (
                    <a
                      href={pushedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 block truncate text-[11px] text-muted-foreground underline"
                    >
                      {t("打开可画设计 →")} {pushedUrl}
                    </a>
                  )}
                </div>
              )}
              {expiresAt && (
                <p className="text-[11px] text-muted-foreground">
                  {t("令牌到期")}：{new Date(expiresAt).toLocaleString()}
                </p>
              )}
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                {designs.length === 0 && (
                  <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                    {busy === "designs"
                      ? t("加载中…")
                      : t("没有设计（或在可画里还没建过）")}
                  </li>
                )}
                {designs.map((design) => (
                  <li
                    key={design.id}
                    className="flex items-center gap-3 px-3 py-2"
                  >
                    {design.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={design.thumbnailUrl}
                        alt=""
                        className="h-9 w-9 rounded object-cover"
                      />
                    ) : (
                      <div className="h-9 w-9 rounded bg-muted" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                      {design.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleLayer(design)}
                      disabled={busy !== null}
                      className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-foreground/80 disabled:opacity-50"
                    >
                      {busy === design.id ? t("分层中…") : t("分层")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
