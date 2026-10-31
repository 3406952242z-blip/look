"use client";

import type { ReactNode } from "react";

import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * 模态框的共用壳子。
 *
 * 为什么不各写各的：手写的 `fixed inset-0` 蒙层没有焦点陷阱、Esc 关不掉、
 * 读屏软件也不知道这是弹窗。这些能力 @base-ui 的 Dialog 全都有，没必要重造。
 *
 * 这里把 DialogContent 剥成"空壳"（无边框、无内边距、无背景），
 * 让调用方原来的卡片样式原样生效 —— 换壳不改形，出问题时好回退。
 */
export function Modal({
  open,
  onClose,
  children,
  className,
  label,
  closeOnBackdrop = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** 读屏用的标题；调用方有可见标题时也应该传，方便快捷键用户 */
  label?: string;
  closeOnBackdrop?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      disablePointerDismissal={!closeOnBackdrop}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={label}
        // 读屏软件靠 aria-modal 判断"这是弹窗，外面暂时不可用"；
        // 打开时把焦点移进来，键盘用户才不会还在页面背后按 Tab。
        aria-modal="true"
        tabIndex={-1}
        ref={(node) => {
          node?.focus?.();
        }}
        className={cn(
          "w-auto max-w-none gap-0 border-0 bg-transparent p-0 shadow-none ring-0",
          className,
        )}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
