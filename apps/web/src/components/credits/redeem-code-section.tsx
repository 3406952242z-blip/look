"use client";

// @credits-system — 兑换码入口（人工收款地区的充值通道）。
//
// 抽成独立组件是因为产品里有两处额度弹层：首页头部那套（credit-balance）和
// 画布/工作区那套（credit-header-button）。只在其中一处提供充值入口，
// 用户在另一处被额度拦住时会找不到地方付钱 —— 所以两处挂同一个组件。

import { ChevronRight, Ticket } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/lib/auth-context";
import { redeemCreditCode } from "@/lib/credits-api";
import { useLocale } from "@/lib/i18n";

export function RedeemCodeSection({
  onRedeemed,
}: {
  /** 兑换成功后刷新余额（各弹层用自己的 hook 刷新） */
  onRedeemed?: () => void | Promise<void>;
}) {
  const { session } = useAuth();
  const { t } = useLocale();

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 展开后自动聚焦输入框（不用 autoFocus：a11y 规则禁止，且它只在首屏挂载时生效）
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = async () => {
    const value = code.trim();
    const token = session?.access_token;
    if (!value || !token || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const result = await redeemCreditCode(token, value);
      setMsg({
        ok: true,
        text: t("兑换成功，已到账 {n} 点额度").replace(
          "{n}",
          String(result.credits),
        ),
      });
      setCode("");
      await onRedeemed?.();
    } catch (error) {
      // 服务端已经给了中文原因（不存在/过期/已用完/已兑过），直接展示
      setMsg({
        ok: false,
        text:
          error instanceof Error ? error.message : t("兑换失败，请检查兑换码"),
      });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setMsg(null);
        }}
        className="mb-3 flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
      >
        <span className="flex items-center gap-2">
          <Ticket className="h-4 w-4" />
          {t("我有兑换码")}
        </span>
        <ChevronRight className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className="mb-3 space-y-2">
      <input
        ref={inputRef}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
        placeholder={t("输入兑换码，如 ABCD-EFGH-JKMN-PQRS")}
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || code.trim().length < 4}
          className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? t("兑换中...") : t("兑换")}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setMsg(null);
          }}
          className="rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
        >
          {t("取消")}
        </button>
      </div>
      {msg && (
        <p
          className={`text-xs ${msg.ok ? "text-success" : "text-destructive"}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
