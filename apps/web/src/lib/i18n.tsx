"use client";

/**
 * Lightweight i18n: zh -> en dictionary lookup keyed by the ORIGINAL Chinese
 * string, so component diffs stay tiny (`t("最近项目")`). Untranslated keys
 * fall back to the Chinese source. Locale persists in localStorage.
 */

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { EN_DICT, ZH_DICT } from "./i18n-dict";

export type Locale = "zh" | "en";

const STORAGE_KEY = "look_locale";

interface LocaleContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (zh: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "zh",
  setLocale: () => {},
  t: (zh) => zh,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("zh");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "en" || saved === "zh") setLocaleState(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.lang = l === "en" ? "en" : "zh-CN";
  }, []);

  const t = useCallback(
    (zh: string) =>
      locale === "en" ? (EN_DICT[zh] ?? zh) : (ZH_DICT[zh] ?? zh),
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}

/**
 * 翻译「已经插过值」的动态文案。
 *
 * 定价卡片这类地方，文案是 `${n} 个任务并行` 拼出来的成品字符串，
 * 直接 t() 查不到（字典里存的是 `{n} 个任务并行` 占位键）。
 * 这里先按模板把数字提出来，再查占位键还原。
 */
const TEMPLATE_PATTERNS: Array<{ re: RegExp; key: string }> = [
  { re: /^([\d,.]+) 积分\/月$/, key: "{n} 积分/月" },
  { re: /^每日 ([\d,.]+) 积分$/, key: "{n} 积分/天" },
  { re: /^([\d,.]+) 个任务并行$/, key: "{n} 个任务并行" },
  { re: /^([\d,.]+) 个并行任务$/, key: "{n} 个并行任务" },
  { re: /^([\d,.]+) 积分$/, key: "{n} 积分" },
  { re: /^([\d,.]+) 积分\/天$/, key: "{n} 积分/天" },
  { re: /^视频 (\S+)$/, key: "视频 {n}" },
  // 画布模板的导入导出回执
  { re: /^已导入 ([\d]+) 个模板$/, key: "已导入 {n} 个模板" },
  { re: /^已导出 ([\d]+) 个模板$/, key: "已导出 {n} 个模板" },
  { re: /^跳过 ([\d]+) 个重复或无效的$/, key: "跳过 {n} 个重复或无效的" },
];

export function tTemplate(text: string, t: (zh: string) => string): string {
  for (const { re, key } of TEMPLATE_PATTERNS) {
    const m = text.match(re);
    if (m) return t(key).replace("{n}", m[1] as string);
  }
  return t(text);
}
