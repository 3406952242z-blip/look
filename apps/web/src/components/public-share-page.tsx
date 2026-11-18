"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import "@excalidraw/excalidraw/index.css";
import { useLocale } from "@/lib/i18n";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/**
 * 甲方视图：链接即身份。
 *
 * 只读画布 + 留言。留言可以挂在具体元素上（下拉选），这样设计师看到的是"这个标题太大"
 * 而不是"左边那个再小一点"。
 */

const Excalidraw = dynamic(
  async () => (await import("@excalidraw/excalidraw")).Excalidraw,
  { ssr: false },
);

type PublicComment = {
  id: string;
  elementId: string | null;
  authorName: string;
  body: string;
  resolved: boolean;
  createdAt: string;
};

type SharePayload = {
  canvasId: string;
  name: string;
  content: {
    elements?: { id: string; type: string; text?: string; fileId?: string }[];
    appState?: unknown;
    /** 服务端只给描述和 URL，图片本体单独取（一张一个请求，可缓存） */
    files?: Record<
      string,
      { id?: string; mimeType?: string; created?: number; url: string }
    >;
  };
  allowComments: boolean;
  comments: PublicComment[];
  /** 只在看历史版本时出现 */
  viewedVersion?: { id: string; label: string; createdAt: string };
};

type VersionItem = { id: string; label: string; createdAt: string };

function serverBase(): string {
  return process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "";
}

export function PublicSharePage({ token }: { token: string }) {
  const { t } = useLocale();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [author, setAuthor] = useState("");
  const [body, setBody] = useState("");
  const [elementId, setElementId] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // Excalidraw 渲染图片靠 files 里的 dataURL。服务端为了不把 1.8MB 塞进 JSON，
  // 只给 URL；这里并发取回来再交给它。少一张不影响其他张，缺图就是缺图。
  const [files, setFiles] = useState<Record<string, unknown> | null>(null);
  const [fileProgress, setFileProgress] = useState({ done: 0, total: 0 });
  const fileInputRef = useRef<HTMLDivElement | null>(null);
  const [versions, setVersions] = useState<VersionItem[]>([]);
  /** "" = 看最新（当前画布），否则是某个快照 id */
  // 分享页首次渲染只自动 fit 一次
  const fittedRef = useRef(false);
  const [viewing, setViewing] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(
          `${serverBase()}/api/share/${token}/versions`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (!response.ok) return;
        const data = (await response.json()) as { versions?: VersionItem[] };
        setVersions(data.versions ?? []);
      } catch {
        // 拿不到版本列表就当没有历史版本，不影响看最新的
      }
    })();
  }, [token]);

  /**
   * 切版本。历史版本的图片是内嵌 dataURL（快照里的文件可能已从画布删掉），
   * 所以这里直接把 content.files 交给 Excalidraw，不再逐个去取 /file/ 接口。
   */
  const selectVersion = useCallback(
    async (versionId: string) => {
      if (versionId === viewing) return;
      try {
        const url = versionId
          ? `${serverBase()}/api/share/${token}/versions/${versionId}`
          : `${serverBase()}/api/share/${token}`;
        const response = await fetch(url, {
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) return;
        const data = (await response.json()) as SharePayload;
        setViewing(versionId);
        setFiles(null);
        setPayload(data);
        if (versionId) setFiles((data.content.files ?? {}) as never);
      } catch {
        // 失败就保持当前视图，不把页面切成错误态
      }
    },
    [token, viewing],
  );

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(`${serverBase()}/api/share/${token}`, {
          signal: AbortSignal.timeout(30_000),
        });
        const data = (await response.json()) as SharePayload & {
          error?: { message?: string };
        };
        if (!response.ok) {
          setError(data.error?.message ?? "链接已失效");
          return;
        }
        setPayload(data);
      } catch {
        setError("画布加载超时，请刷新重试。");
      }
    })();
  }, [token]);

  useEffect(() => {
    if (!payload) return;
    // 看历史版本时图片是快照里内嵌的 dataURL（selectVersion 已经塞进 files），
    // 不要再走 /file/ 逐个下载那条路 —— 快照里的文件可能已经不在当前画布了。
    if (viewing) return;
    const entries = Object.entries(payload.content.files ?? {});
    if (entries.length === 0) {
      setFiles({});
      return;
    }
    let cancelled = false;
    setFileProgress({ done: 0, total: entries.length });
    void (async () => {
      const out: Record<string, unknown> = {};
      let done = 0;
      await Promise.all(
        entries.map(async ([id, file]) => {
          try {
            const response = await fetch(`${serverBase()}${file.url}`, {
              signal: AbortSignal.timeout(45_000),
            });
            if (!response.ok) return;
            const blob = await response.blob();
            const dataURL = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            });
            out[id] = {
              id,
              mimeType: file.mimeType ?? blob.type ?? "image/png",
              created: file.created ?? 0,
              dataURL,
            };
          } catch {
            // 单张失败不拖累其他图：能看几张看几张，比整页等死强
          } finally {
            done += 1;
            if (!cancelled) setFileProgress({ done, total: entries.length });
          }
        }),
      );
      if (!cancelled) setFiles(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [payload]);

  const elements = useMemo(() => payload?.content?.elements ?? [], [payload]);
  const named = useMemo(
    () =>
      elements
        .filter(
          (element) => element.type === "image" || element.type === "text",
        )
        .slice(0, 40),
    [elements],
  );

  const submit = useCallback(async () => {
    if (body.trim().length === 0) return;
    setSending(true);
    try {
      const response = await fetch(
        `${serverBase()}/api/share/${token}/comments`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            body: body.trim(),
            ...(author.trim() ? { authorName: author.trim() } : {}),
            ...(elementId ? { elementId } : {}),
          }),
        },
      );
      const data = (await response.json()) as {
        comment?: PublicComment;
        error?: { message?: string };
      };
      if (!response.ok || !data.comment) {
        setError(data.error?.message ?? "发送失败");
        return;
      }
      setPayload((prev) =>
        prev ? { ...prev, comments: [...prev.comments, data.comment!] } : prev,
      );
      setBody("");
      setSent(true);
      setTimeout(() => setSent(false), 2500);
    } finally {
      setSending(false);
    }
  }, [author, body, elementId, token]);

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-6">
        <div className="text-center">
          <p className="text-[15px] font-medium text-neutral-900">{error}</p>
          <p className="mt-1 text-[13px] text-neutral-500">
            {t("请向设计师索取新的链接。")}
          </p>
        </div>
      </main>
    );
  }

  if (!payload) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white">
        <p className="text-[13px] text-neutral-500">{t("加载中…")}</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col bg-white lg:flex-row">
      <div
        ref={fileInputRef}
        className="relative h-[62vh] min-h-[380px] flex-1 lg:h-screen"
      >
        {files === null ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-[13px] text-neutral-500">
              {t("正在取图")} {fileProgress.done} / {fileProgress.total}
            </p>
          </div>
        ) : (
          <Excalidraw
            initialData={{
              elements: (payload.content.elements ?? []) as never,
              files: files as never,
              appState: {
                viewBackgroundColor: "#FFFFFF",
                viewModeEnabled: true,
                zenModeEnabled: true,
                ...(payload.content.appState ?? {}),
              },
            }}
            viewModeEnabled
            excalidrawAPI={(api: ExcalidrawImperativeAPI) => {
              // 分享页必须自己 fit 一次：默认视口停在原点，客户打开只看到
              // 半张牌加一大片空白，第一反应就是「图没出来」。
              // 只做一次，之后用户缩放/平移不再干预。
              if (fittedRef.current) return;
              fittedRef.current = true;
              requestAnimationFrame(() => {
                try {
                  api.scrollToContent(api.getSceneElements?.() ?? [], {
                    fitToContent: true,
                    animate: false,
                  });
                } catch {
                  // 老版本 Excalidraw 没有这个签名，让用户自己缩放即可
                }
              });
            }}
          />
        )}
        <div className="absolute left-3 top-3 flex items-center gap-2">
          <div className="rounded-lg bg-white/90 px-2.5 py-1 text-[12px] font-medium text-neutral-800 shadow">
            {payload.name} · 只读
            {viewing ? ` · ${t("历史版本")}` : ""}
          </div>
          {versions.length > 0 && (
            <select
              value={viewing}
              onChange={(e) => void selectVersion(e.target.value)}
              className="rounded-lg bg-white/90 px-2 py-1 text-[12px] text-neutral-800 shadow outline-none"
            >
              <option value="">{t("最新版本")}</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {(version.label.trim() || t("未命名版本")) +
                    " · " +
                    new Date(version.createdAt).toLocaleDateString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                    })}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <aside className="flex w-full flex-col gap-3 border-t border-neutral-200 p-4 lg:h-screen lg:w-[340px] lg:border-l lg:border-t-0 lg:overflow-y-auto">
        <div>
          <h1 className="text-[15px] font-semibold text-neutral-900">
            {t("意见直接留在这里")}
          </h1>
          <p className="mt-0.5 text-[12px] leading-snug text-neutral-500">
            {t("选一个元素再写，设计师就知道你说的是哪一块。不需要注册。")}
          </p>
        </div>

        {payload.allowComments ? (
          <div className="flex flex-col gap-1.5">
            <input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={t("你的名字（可留空）")}
              className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-[13px] outline-none focus:border-neutral-500"
            />
            <select
              value={elementId}
              onChange={(e) => setElementId(e.target.value)}
              className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-[13px] outline-none focus:border-neutral-500"
            >
              <option value="">{t("针对整张画面")}</option>
              {named.map((element, index) => (
                <option key={element.id} value={element.id}>
                  {element.type === "image"
                    ? `图片 ${index + 1}`
                    : `文字「${(element.text ?? "").slice(0, 12)}」`}
                </option>
              ))}
            </select>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              placeholder={t("哪里要改、改成什么")}
              className="resize-none rounded-lg border border-neutral-300 px-2.5 py-1.5 text-[13px] outline-none focus:border-neutral-500"
            />
            <button
              type="button"
              onClick={() => void submit()}
              disabled={sending || body.trim().length === 0}
              className="rounded-lg bg-neutral-900 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40"
            >
              {sending ? "发送中…" : sent ? "已发送" : "留下意见"}
            </button>
          </div>
        ) : (
          <p className="text-[12px] text-neutral-500">
            {t("这个链接只读，不接收意见。")}
          </p>
        )}

        <div className="mt-1">
          <h2 className="mb-1 text-[12px] font-medium text-neutral-700">
            已有意见{" "}
            {payload.comments.length > 0 ? `(${payload.comments.length})` : ""}
          </h2>
          {payload.comments.length === 0 ? (
            <p className="text-[12px] text-neutral-400">
              {t("还没有人留言。")}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {payload.comments.map((comment) => (
                <li
                  key={comment.id}
                  className={`rounded-lg border px-2 py-1.5 ${
                    comment.resolved
                      ? "border-neutral-200 opacity-60"
                      : "border-neutral-300"
                  }`}
                >
                  <div className="flex items-center gap-1 text-[10px] text-neutral-500">
                    <span className="font-medium text-neutral-800">
                      {comment.authorName}
                    </span>
                    {comment.elementId && (
                      <span className="rounded bg-neutral-100 px-1">
                        {t("指定元素")}
                      </span>
                    )}
                    {comment.resolved && <span>{t("已处理")}</span>}
                  </div>
                  <p className="mt-0.5 text-[12px] leading-snug text-neutral-800">
                    {comment.body}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </main>
  );
}
