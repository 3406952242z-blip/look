"use client";

import { Check, MessageSquare, X } from "lucide-react";
import { useState } from "react";

import { useLocale } from "@/lib/i18n";
import type { CanvasComment } from "@/lib/server-api";

/**
 * 画布批注面板（自用）。
 *
 * 和「分享面板里的发布版本」不是一回事：那是发给甲方的里程碑，
 * 这是自己给自己留的话 —— 「这块配色再压一压」「客户说要改字号」。
 * 之前这类念头只能记在别的笔记软件里，下次打开画布早忘了指的是哪块。
 */
export function CanvasCommentsPanel({
  open,
  onClose,
  comments,
  loading,
  onAdd,
  onResolve,
}: {
  open: boolean;
  onClose: () => void;
  comments: CanvasComment[];
  loading: boolean;
  onAdd: (body: string) => Promise<void>;
  onResolve: (id: string) => Promise<void>;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  if (!open) return null;

  const submit = async () => {
    const body = draft.trim();
    if (body.length === 0 || saving) return;
    setSaving(true);
    try {
      await onAdd(body);
      setDraft("");
    } finally {
      setSaving(false);
    }
  };

  const openItems = comments.filter((c) => !c.resolved);
  const doneItems = comments.filter((c) => c.resolved);

  const fmt = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const row = (c: CanvasComment, dim: boolean) => (
    <li
      key={c.id}
      className={[
        "group rounded-xl border border-border/60 px-3 py-2.5",
        dim ? "opacity-55" : "bg-card",
      ].join(" ")}
    >
      <p
        className={[
          "whitespace-pre-wrap text-[13px] leading-relaxed",
          dim ? "line-through decoration-muted-foreground/50" : "",
        ].join(" ")}
      >
        {c.body}
      </p>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="text-[11px] text-muted-foreground">
          {fmt(c.createdAt)}
        </span>
        {!c.resolved ? (
          <button
            type="button"
            disabled={pendingId === c.id}
            onClick={async () => {
              setPendingId(c.id);
              try {
                await onResolve(c.id);
              } catch (e) {
                // 失败就保持未处理状态：标成已处理但数据库没改，等于骗自己
                console.error("[comments] resolve failed:", e);
              } finally {
                setPendingId(null);
              }
            }}
            className="ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:bg-accent/20 hover:text-foreground group-hover:opacity-100 disabled:opacity-40"
          >
            <Check className="size-3" />
            {t("已处理")}
          </button>
        ) : (
          <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
            <Check className="size-3" />
            {t("已处理")}
          </span>
        )}
      </div>
    </li>
  );

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-l border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <MessageSquare className="size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">{t("批注")}</span>
        {openItems.length > 0 ? (
          <span className="rounded-full bg-accent/20 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {openItems.length}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭")}
          className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-accent/20 hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="border-b border-border/60 p-2.5">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // 回车提交、Shift+回车换行 —— 记一句话不该要求先挪去点按钮
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={2}
          placeholder={t("给自己留一句：这块配色再压一压…")}
          className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-2 text-[13px] leading-relaxed outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={saving || draft.trim().length === 0}
          className="mt-1.5 w-full rounded-lg bg-foreground py-1.5 text-[12px] text-background transition-opacity disabled:opacity-35"
        >
          {saving ? t("保存中…") : t("记下")}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {loading ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t("载入中…")}
          </p>
        ) : comments.length === 0 ? (
          <p className="py-6 text-center text-xs leading-relaxed text-muted-foreground">
            {t("还没有批注。想到什么随手记一条，比记在别的软件里强。")}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {openItems.map((c) => row(c, false))}
            </ul>
            {doneItems.length > 0 ? (
              <>
                <p className="mb-1.5 mt-3 px-1 text-[11px] text-muted-foreground">
                  {t("已处理")}
                </p>
                <ul className="flex flex-col gap-2">
                  {doneItems.map((c) => row(c, true))}
                </ul>
              </>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}