"use client";

/**
 * Lightweight i18n: zh -> en dictionary lookup keyed by the ORIGINAL Chinese
 * string, so component diffs stay tiny (`t("最近项目")`). Untranslated keys
 * fall back to the Chinese source. Locale persists in localStorage.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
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
    let next: Locale = "zh";
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "en" || saved === "zh") next = saved;
    } catch {
      /* storage unavailable */
    }
    setLocaleState(next);
    // The document ships as zh-CN; a visitor who chose English needs the attribute to
    // follow, or CJK-aware fonts and line breaking stay on the wrong locale.
    document.documentElement.lang = next === "en" ? "en" : "zh-CN";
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

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}
