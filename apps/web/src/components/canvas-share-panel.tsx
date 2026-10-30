"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n";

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

  const auth = { authorization: `Bearer ${accessToken}` };

  const loadComments = useCallback(async () => {
    const response = await fetch(`${serverBase()}/api/canvases/${canvasId}/comments`, {
      headers: auth,
    });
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
      const response = await fetch(`${serverBase()}/api/canvases/${canvasId}/share`, {
        method: "POST",
        headers: auth,
      });
      const body = (await response.json()) as { token?: string; error?: { message?: string } };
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
      await fetch(`${serverBase()}/api/canvases/${canvasId}/comments/${commentId}/resolve`, {
        method: "POST",
        headers: auth,
      });
      setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, resolved: true } : c)));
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
        ...(brief.targetSize.trim() ? { targetSize: brief.targetSize.trim() } : {}),
      };
      const response = await fetch(`${serverBase()}/api/canvases/${canvasId}/brief`, {
        method: "PUT",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { brief?: CanvasBrief; error?: { message?: string } };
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

  const openCount = comments.filter((c) => !c.resolved).length;

  return (
    <div className="absolute right-3 top-14 z-30 flex w-[300px] flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xl">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-foreground">{t("分享与评论")}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭分享面板")}
          className="rounded px-1.5 py-0.5 text-[12px] text-muted-foreground hover:text-foreground"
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
              className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-[11px] text-foreground"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={createLink}
                disabled={busy}
                className="flex-1 rounded-lg border border-border px-2 py-1 text-[11px] text-foreground disabled:opacity-50"
              >
                {t("复制")}
              </button>
              <button
                type="button"
                onClick={revoke}
                disabled={busy}
                className="flex-1 rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:text-red-500 disabled:opacity-50"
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
            className="rounded-lg bg-foreground px-2 py-1.5 text-[12px] font-medium text-background disabled:opacity-50"
          >
            {busy ? "生成中…" : "生成甲方可见链接"}
          </button>
        )}
        <p className="text-[10px] leading-snug text-muted-foreground">
          {t("甲方打开就能看，点元素留意见，不用注册。链接可随时撤回。")}
        </p>
      </div>

      <div>
        <p className="mb-1 text-[12px] font-medium text-foreground">
          评论 {openCount > 0 ? `(${openCount} 条待处理)` : ""}
        </p>
        {comments.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">{t("还没有评论。")}</p>
        ) : (
          <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto">
            {comments.map((comment) => (
              <li
                key={comment.id}
                className={`rounded-lg border px-2 py-1.5 ${
                  comment.resolved ? "border-dashed border-border opacity-60" : "border-border"
                }`}
              >
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.authorName}</span>
                  <span>
                    {new Date(comment.createdAt).toLocaleString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {comment.elementId && <span className="rounded bg-muted px-1">{t("元素")}</span>}
                  {!comment.resolved && (
                    <button
                      type="button"
                      onClick={() => void resolve(comment.id)}
                      className="ml-auto rounded px-1 hover:text-foreground"
                    >
                      {t("已处理")}
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] leading-snug text-foreground">{comment.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border pt-2">
        <p className="mb-1 text-[12px] font-medium text-foreground">{t("项目要求（巡检会照着查）")}</p>
        <div className="flex flex-col gap-1">
          <input
            value={brief.requiredText}
            onChange={(e) => setBrief((b) => ({ ...b, requiredText: e.target.value }))}
            placeholder={t("必须出现的文案，逗号分隔")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-[11px] outline-none focus:border-foreground/30"
          />
          <input
            value={brief.forbiddenText}
            onChange={(e) => setBrief((b) => ({ ...b, forbiddenText: e.target.value }))}
            placeholder={t("不能出现的词，逗号分隔")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-[11px] outline-none focus:border-foreground/30"
          />
          <input
            value={brief.brandColors}
            onChange={(e) => setBrief((b) => ({ ...b, brandColors: e.target.value }))}
            placeholder={t("品牌色如 #1B4332, #F5EDE0")}
            className="w-full rounded-lg border border-border bg-transparent px-2 py-1 text-[11px] outline-none focus:border-foreground/30"
          />
          <button
            type="button"
            onClick={saveBrief}
            disabled={busy}
            className="mt-0.5 rounded-lg border border-border px-2 py-1 text-[11px] text-foreground disabled:opacity-50"
          >
            {t("保存要求")}
          </button>
        </div>
      </div>

      {note && <p className="text-[10px] text-muted-foreground">{note}</p>}
    </div>
  );
}