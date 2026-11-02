"use client";

import { useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import {
  Brain,
  Compass,
  CreditCard,
  Frame,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Palette,
  Plug,
  Settings,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * 全站命令面板（⌘K / Ctrl+K）。
 *
 * 存在的理由：这个产品的功能入口已经到十几个页面，再加顶栏图标不如给一条
 * 键盘通道。搜索是"子序列匹配"——打 gzx 也能命中"工作台"，中文用户不用切换
 * 输入法去输拼音。
 *
 * 三件事必须成立，否则面板就是个装饰：
 * 1. 任何页面按 ⌘K 都能开（挂在根布局，不在业务组件里）；
 * 2. 上下键 + 回车 + Esc 全部可用，选中项永远在视野内；
 * 3. 打开时不抢输入框焦点以外的东西，关闭后焦点还给原来的元素。
 */

type PaletteItem = {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: LucideIcon;
  run: () => void;
  keywords?: string;
};

const ROUTES: Array<{
  href: string;
  zh: string;
  en: string;
  icon: LucideIcon;
}> = [
  { href: "/home", zh: "工作台", en: "Workspace", icon: LayoutGrid },
  { href: "/projects", zh: "项目", en: "Projects", icon: Layers },
  { href: "/assets", zh: "素材", en: "Assets", icon: ImageIcon },
  { href: "/skills", zh: "技能库", en: "Skills", icon: Sparkles },
  { href: "/brand-kit", zh: "品牌套件", en: "Brand kit", icon: Palette },
  { href: "/commissions", zh: "委托", en: "Commissions", icon: Users },
  { href: "/memories", zh: "记忆", en: "Memories", icon: Brain },
  { href: "/connectors", zh: "连接器", en: "Connectors", icon: Plug },
  { href: "/explore", zh: "探索", en: "Explore", icon: Compass },
  { href: "/pricing", zh: "定价", en: "Pricing", icon: CreditCard },
  { href: "/settings", zh: "设置", en: "Settings", icon: Settings },
  { href: "/profile", zh: "我的主页", en: "Profile", icon: UserRound },
];

/** 子序列匹配：query 的每个字符按顺序出现即算命中，连续命中给更高分。 */
function score(text: string, query: string) {
  if (!query) return 1;
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  let ti = 0;
  let hits = 0;
  let streak = 0;
  let best = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return 0;
    streak = found === ti ? streak + 1 : 1;
    best = Math.max(best, streak);
    hits += 1;
    ti = found + 1;
  }
  return hits + best * 2 + (t.startsWith(q) ? 6 : 0);
}

export function CommandPalette() {
  const router = useRouter();
  const { locale, setLocale, t } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActive(0);
    returnFocus.current?.focus?.();
  }, []);

  const items = useMemo<PaletteItem[]>(() => {
    const groups = {
      page: t("页面"),
      canvas: t("画布"),
      lang: t("语言"),
    };
    const pages: PaletteItem[] = ROUTES.map((r) => ({
      id: `go:${r.href}`,
      label: locale === "en" ? r.en : r.zh,
      hint: r.href,
      group: groups.page,
      icon: r.icon,
      keywords: `${r.zh} ${r.en} ${r.href}`,
      run: () => router.push(r.href),
    }));

    const canvas: PaletteItem[] = [
      {
        id: "canvas:new",
        label: t("新建画布"),
        hint: "/canvas",
        group: groups.canvas,
        icon: Frame,
        keywords: "new canvas huabu xinjian",
        run: () => router.push("/canvas"),
      },
      {
        id: "canvas:latest",
        label: t("打开最近的项目"),
        hint: "/projects",
        group: groups.canvas,
        icon: Layers,
        keywords: "recent project zuijin",
        run: () => router.push("/projects"),
      },
    ];

    const lang: PaletteItem[] = [
      {
        id: "lang:switch",
        label: locale === "en" ? "切换到中文" : "Switch to English",
        group: groups.lang,
        icon: Compass,
        keywords: "language locale zhongying",
        run: () => setLocale(locale === "en" ? "zh" : "en"),
      },
    ];

    return [...pages, ...canvas, ...lang];
  }, [locale, router, setLocale, t]);

  const results = useMemo(() => {
    return items
      .map((item) => ({
        item,
        s: score(`${item.label} ${item.keywords ?? ""} ${item.group}`, query),
      }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.item);
  }, [items, query]);

  /* 键盘：⌘K 开合。挂在 document 上，任何页面都生效。 */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isPaletteKey =
        (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if (isPaletteKey) {
        e.preventDefault();
        setOpen((prev) => {
          if (prev) return false;
          returnFocus.current = document.activeElement as HTMLElement | null;
          return true;
        });
        return;
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  /* 外部按钮也可以开面板：window.dispatchEvent(new Event("look:palette")) */
  useEffect(() => {
    function onOpen() {
      returnFocus.current = document.activeElement as HTMLElement | null;
      setOpen(true);
    }
    window.addEventListener("look:palette", onOpen);
    return () => window.removeEventListener("look:palette", onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, []);

  /* 选中项滚进视野，用 block:"nearest" 免得整页跳动 */
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-index="${active}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (results.length === 0 ? 0 : (i + 1) % results.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) =>
        results.length === 0 ? 0 : (i - 1 + results.length) % results.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = results[active];
      if (item) {
        close();
        item.run();
      }
    }
  }

  let lastGroup = "";

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="palette"
          className="fixed inset-0 z-[120] flex items-start justify-center px-4 pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          <button
            type="button"
            aria-label={t("关闭")}
            className="absolute inset-0 cursor-default bg-foreground/25 backdrop-blur-[2px]"
            onClick={close}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t("命令面板")}
            className="relative w-full max-w-[620px] overflow-hidden rounded-[10px] border border-border bg-popover text-popover-foreground shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_28px_60px_-24px_rgba(22,24,28,0.45)]"
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{
              type: "spring",
              stiffness: 380,
              damping: 32,
              mass: 0.7,
            }}
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <span className="font-mono text-[13px] text-accent">⌘</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onInputKey}
                placeholder={t("跳到哪，或者要做的事…")}
                className="h-7 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
                aria-autocomplete="list"
                aria-controls="palette-results"
                spellCheck={false}
              />
              <kbd className="rounded-[3px] border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                esc
              </kbd>
            </div>

            <div
              id="palette-results"
              ref={listRef}
              className="max-h-[52vh] overflow-y-auto py-2"
              role="listbox"
            >
              {results.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">
                  {t("没有这一项")}
                </p>
              ) : (
                results.map((item, index) => {
                  const showGroup = item.group !== lastGroup;
                  lastGroup = item.group;
                  const Icon = item.icon;
                  return (
                    <div key={item.id}>
                      {showGroup ? (
                        <div className="px-4 pb-1 pt-3 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                          {item.group}
                        </div>
                      ) : null}
                      <button
                        type="button"
                        data-index={index}
                        role="option"
                        aria-selected={index === active}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => {
                          close();
                          item.run();
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] transition-colors",
                          index === active
                            ? "bg-secondary text-foreground"
                            : "text-foreground/80",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-4 shrink-0",
                            index === active
                              ? "text-accent"
                              : "text-muted-foreground",
                          )}
                          strokeWidth={1.6}
                        />
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.hint ? (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {item.hint}
                          </span>
                        ) : null}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-4 border-t border-border px-4 py-2 font-mono text-[11px] text-muted-foreground">
              <span>↑↓ {t("选择")}</span>
              <span>↵ {t("打开")}</span>
              <span>esc {t("关闭")}</span>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
