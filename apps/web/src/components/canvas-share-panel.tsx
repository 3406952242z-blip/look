"use client";

import { useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";

/**
 * 分享 / 评论 / 项目要求 —— 一个面板解决"给甲方看"这段路。
 *
 * 甲方打开链接就能在具体元素上留言，不用注册；设计师在这里看到留言、标已解决，
 * 并把"这次必须出现什么"写成 brief，巡检会照着它查。
 */

export type CanvasComment = {
  id: string;
  elementId: string | null;
  x: number | null;
  y: number | null;
  authorName: string;
  body: string;
  resolved: boolean;
  createdAt: string;
};

export type CanvasBrief = {
  requiredText?: string[];
  forbiddenText?: string[];
  brandColors?: string[];
  targetSize?: string;
};

/** 历史版本（只够画一个列表项，内容在分享页按需拉） */
export type CanvasVersionItem = {
  id: string;
  label: string;
  createdAt: string;
};

function serverBase(): string {
  return process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "";
}

export function CanvasSharePanel({
  canvasId,
  accessToken,
  onClose,
  onBriefSaved,
}: {
  canvasId: string;
  accessToken: string;
  onClose: () => void;
  onBriefSaved: (brief: CanvasBrief) => void;
}) {
  const { t } = useLocale();
  const [link, setLink] = useState<string | null>(null);
  const [comments, setComments] = useState<CanvasComment[]>([]);
  const [brief, setBrief] = useState({
    requiredText: "",
    forbiddenText: "",
    brandColors: "",
    targetSize: "",
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [versions, setVersions] = useState<CanvasVersionItem[]>([]);
  const [versionLabel, setVersionLabel] = useState("");

  const auth = { authorization: `Bearer ${accessToken}` };

  const loadComments = useCallback(async () => {
    const response = await fetch(
      `${serverBase()}/api/canvases/${canvasId}/comments`,
      {
        headers: auth,
      },
    );
    if (response.ok) {
      const body = (await response.json()) as { comments: CanvasComment[] };
      setComments(body.comments);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId, accessToken]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  const createLink = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(
        `${serverBase()}/api/canvases/${canvasId}/share`,
        {
          method: "POST",
          headers: auth,
        },
      );
      const body = (await response.json()) as {
        token?: string;
        error?: { message?: string };
      };
      if (!response.ok || !body.token) {
        setNote(body.error?.message ?? "生成链接失败");
        return;
      }
      const url = `${window.location.origin}/share/${body.token}`;
      setLink(url);
      try {
        await navigator.clipboard.writeText(url);
        setNote("链接已复制，发给甲方即可");
      } catch {
        setNote("链接已生成，复制下面这行发给甲方");
      }
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId, accessToken]);

  const revoke = useCallback(async () => {
    setBusy(true);
    try {
      await fetch(`${serverBase()}/api/canvases/${canvasId}/share`, {
        method: "DELETE",
        headers: auth,
      });
      setLink(null);
      setNote("链接已撤回，旧链接立即失效");
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId, accessToken]);

  const resolve = useCallback(
    async (commentId: string) => {
      const response = await fetch(
        `${serverBase()}/api/canvases/${canvasId}/comments/${commentId}/resolve`,
        {
          method: "POST",
          headers: auth,
          // 空 body + application/json 会被 Fastify 400 掉，必须发个 {}
          body: JSON.stringify({}),
        },
      );
      // 原来不检查结果：失败也把界面标成已处理，用户以为改完了其实没有
      if (!response.ok) {
        throw new Error(`标记处理失败 (${response.status})`);
      }
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, resolved: true } : c)),
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canvasId, accessToken],
  );

  const saveBrief = useCallback(async () => {
    setBusy(true);
    try {
      const payload: CanvasBrief = {
        requiredText: brief.requiredText
          .split(/[,，\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        forbiddenText: brief.forbiddenText
          .split(/[,，\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        brandColors: brief.brandColors
          .split(/[,，\s]/)
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^#[0-9A-F]{6}$/.test(s)),
        ...(brief.targetSize.trim()
          ? { targetSize: brief.targetSize.trim() }
          : {}),
      };
      const response = await fetch(
        `${serverBase()}/api/canvases/${canvasId}/brief`,
        {
          method: "PUT",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body = (await response.json()) as {
        brief?: CanvasBrief;
        error?: { message?: string };
      };
      if (!response.ok) {
        setNote(body.error?.message ?? "保存失败");
        return;
      }
      onBriefSaved(body.brief ?? {});
      setNote("项目要求已保存，巡检会按它检查");
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brief, canvasId, accessToken]);
  /**
   * 把一条甲方评论转成改稿要求，交给对话里的 agent 处理。
   *
   * 为什么落到对话而不是自己改：改稿要经过「方案确认 → 才动图」这条闸门，
   * 而闸门在 agent 那边（propose_plan）。这里只负责把评论翻译成一句人话，
   * 剩下的走已有的确认流程，不新造一套审批状态机。
   *
   * 跨面板通信用自定义事件：分享面板与 ChatSidebar 是同级的两个动态组件，
   * 没有共同的父级可以传回调（ChatSidebar 还是 no-ssr 动态加载的），
   * 为了一个按钮去改两边的构造代价更大。
   */
  const requestRevision = (comment: {
    id: string;
    body: string;
    elementId?: string | null;
  }) => {
    const target = comment.elementId ? `[元素 ${comment.elementId}] ` : "";
    const text = `按甲方评论改稿：\n- ${target}${comment.body}\n\n先给改稿方案，我确认后再动图。`;
    window.dispatchEvent(
      new CustomEvent("look:send-message", { detail: { text } }),
    );
  };

  const openCount = comments.filter((c) => !c.resolved).length;

  /**
   * 把「所有未解决评论」一次交给 agent。
   *
   * 逐条点「改稿」在客户一次留了五六条意见时会把对话切碎，agent 也可能按顺序
   * 反复推翻自己。这里合并成一轮，并明确要求先合并重复诉求——但闸门还是原有的
   * 那一个（句子里写「先给方案我确认」，走既有 propose_plan），不另造审批态。
   */
  const requestAllOpenRevisions = () => {
    const open = comments.filter((c) => !c.resolved);
    if (open.length === 0) return;
    const lines = open.map((comment, index) => {
      const target = comment.elementId ? `[元素 ${comment.elementId}] ` : "";
      const who = comment.authorName ? `${comment.authorName}：` : "";
      return `${index + 1}. ${target}${who}${comment.body}`;
    });
    const text = [
      `客户在评审链接里留下了 ${open.length} 条未解决意见，请合并重复诉求后逐条处理：`,
      ...lines,
      "先给改稿方案，我确认后再动图；哪一条做不到请直接说明，不要假装已经改好。",
    ].join("\n");
    window.dispatchEvent(
      new CustomEvent("look:send-message", { detail: { text } }),
    );
  };

  /**
   * 版本快照：只发布「这一刻」，不是每次自动保存都快照。
   *
   * 甲方要在同一条链接里回看历史版本（客户常说「上一版更好」），而画布一行可能 8MB，
   * 所以由人显式点发布。发布后面板里能看到列表，甲方那边会多一个版本下拉。
   */
  const loadVersions = useCallback(async () => {
    try {
      const response = await fetch(
        `${serverBase()}/api/canvases/${canvasId}/versions`,
        { headers: auth },
      );
      if (!response.ok) return;
      const body = (await response.json()) as {
        versions?: CanvasVersionItem[];
      };
      setVersions(body.versions ?? []);
    } catch {
      // 表还没建 / 网络抖动都不该让面板报错，列表保持空即可
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId, accessToken]);

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  const publishVersion = async () => {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(
        `${serverBase()}/api/canvases/${canvasId}/versions`,
        {
          method: "POST",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify({ label: versionLabel.trim() }),
        },
      );
      const body = (await response.json()) as {
        version?: CanvasVersionItem;
        error?: { message?: string };
      };
      if (!response.ok) {
        setNote(body.error?.message ?? t("发布失败，请重试"));
        return;
      }
      setVersionLabel("");
      setNote(t("已发布，甲方刷新链接即可回看"));
      await loadVersions();
    } catch {
      setNote(t("发布失败，请重试"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute right-3 top-14 z-30 flex w-[300px] flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xl">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-foreground">
          {t("分享与评论")}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭分享面板")}
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
        >
          ✕
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        {link ? (
          <>
            <input
              readOnly
              value={link}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-xs text-foreground"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={createLink}
                disabled={busy}
                className="flex-1 rounded-lg border border-border px-2 py-1 text-xs text-foreground disabled:opacity-50"
              >
                {t("复制")}
              </button>
              <button
                type="button"
                onClick={revoke}
                disabled={busy}
                className="flex-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:text-red-500 disabled:opacity-50"
              >
                {t("撤回")}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={createLink}
            disabled={busy}
            className="rounded-lg bg-foreground px-2 py-1.5 text-xs font-medium text-background disabled:opacity-50"
          >
            {busy ? "生成中…" : "生成甲方可见链接"}
          </button>
        )}
        <p className="text-xs leading-snug text-muted-foreground">
          {t("甲方打开就能看，点元素留意见，不用注册。链接可随时撤回。")}
        </p>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-foreground">
            评论 {openCount > 0 ? `(${openCount} 条待处理)` : ""}
          </p>
          {openCount > 1 && (
            <button
              type="button"
              onClick={requestAllOpenRevisions}
              className="rounded-md border border-border px-1.5 py-0.5 text-xs text-foreground hover:bg-muted"
            >
              {t("合并改稿")} ({openCount})
            </button>
          )}
        </div>
        {comments.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("还没有评论。")}
          </p>
        ) : (
          <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto">
            {comments.map((comment) => (
              <li
                key={comment.id}
                className={`rounded-lg border px-2 py-1.5 ${
                  comment.resolved
                    ? "border-dashed border-border opacity-60"
                    : "border-border"
                }`}
              >
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {comment.authorName}
                  </span>
                  <span>
                    {new Date(comment.createdAt).toLocaleString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {comment.elementId && (
                    <span className="rounded bg-muted px-1">{t("元素")}</span>
                  )}
                  {!comment.resolved && (
                    <>
                      <button
                        type="button"
                        onClick={() => requestRevision(comment)}
                        title={t("把这条评论变成改稿要求，交给 agent 出方案")}
                        className="ml-auto rounded px-1 hover:text-foreground"
                      >
                        {t("转成改稿")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void resolve(comment.id).catch((e) => {
                            console.error("[share] resolve failed:", e);
                          });
                        }}
                        className="rounded px-1 hover:text-foreground"
                      >
                        {t("已处理")}
                      </button>
                    </>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-snug text-foreground">
                  {comment.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border pt-2">
        <p className="mb-1 text-xs font-medium text-foreground">
          {t("版本快照")} {versions.length > 0 ? `(${versions.length})` : ""}
        </p>
        <div className="flex flex-col gap-1">
          <div className="flex gap-1.5">
            <input
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              placeholder={t("这版叫什么（可选）")}
              className="min-w-0 flex-1 rounded-lg border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-foreground/30"
            />
            <button
              type="button"
              onClick={() => void publishVersion()}
              disabled={busy}
              className="shrink-0 rounded-lg bg-foreground px-2 py-1 text-xs font-medium text-background disabled:opacity-50"
            >
              {t("发布当前版本")}
            </button>
          </div>
          <p className="text-xs leading-snug text-muted-foreground">
            {t("发布后甲方能在同一条链接里回看历史版本；不发布就不对外。")}
          </p>
          {versions.length > 0 && (
            <ul className="flex max-h-[120px] flex-col gap-0.5 overflow-y-auto">
              {versions.map((version, index) => (
                <li
                  key={version.id}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <span className="text-foreground">
                    {version.label.trim() || t("未命名版本")}
                  </span>
                  <span>
                    {new Date(version.createdAt).toLocaleString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {index === 0 && (
                    <span className="rounded bg-muted px-1">{t("最新")}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="border-t border-border pt-2">
        <p className="mb-1 text-xs font-medium text-foreground">
          {t("项目要求（巡检会照着查）")}
        </p>
        <div className="flex flex-col gap-1">
          <input
            value={brief.requiredText}
            onChange={(e) =>
              setBrief((b) => ({ ...b, requiredText: e.target.value }))
            }
            placeholder={t("必须出现的文案，逗号分隔")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-foreground/30"
          />
          <input
            value={brief.forbiddenText}
            onChange={(e) =>
              setBrief((b) => ({ ...b, forbiddenText: e.target.value }))
            }
            placeholder={t("不能出现的词，逗号分隔")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-foreground/30"
          />
          <input
            value={brief.brandColors}
            onChange={(e) =>
              setBrief((b) => ({ ...b, brandColors: e.target.value }))
            }
            placeholder={t("品牌色如 #1B4332, #F5EDE0")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-foreground/30"
          />
          <button
            type="button"
            onClick={saveBrief}
            disabled={busy}
            className="mt-0.5 rounded-lg border border-border px-2 py-1 text-xs text-foreground disabled:opacity-50"
          >
            {t("保存要求")}
          </button>
        </div>
      </div>

      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
