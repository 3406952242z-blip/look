"use client";

import { useLocale } from "@/lib/i18n";

/** 中文 / English segmented switch used on the settings page. */
export function LanguageSwitcher() {
  const { locale, setLocale } = useLocale();
  return (
    <div className="mb-4 inline-flex gap-1 rounded-lg bg-muted p-1">
      {(
        [
          ["zh", "中文"],
          ["en", "English"],
        ] as const
      ).map(([code, label]) => (
        <button
          key={code}
          type="button"
          onClick={() => setLocale(code)}
          className={`min-h-[36px] rounded-md px-3 text-sm transition-colors ${
            locale === code
              ? "bg-card font-medium text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
