"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useLocale } from "../../lib/i18n";
import { type ParsedGuidance, parseGuidance } from "../../lib/parse-brand-guidance";
import { SectionHeader } from "./section-header";

interface GuidanceSectionProps {
  value: string | null;
  onSave: (text: string | null) => void;
  /** 已有资产，用来在提取时跳过重复的 */
  existingColorHexes?: string[];
  existingFontNames?: string[];
  /** 把解析出来的颜色/字体落成真正的资产 */
  onExtract?: (parsed: ParsedGuidance) => void;
}

const DEBOUNCE_MS = 1000;

export function GuidanceSection({
  value,
  onSave,
  existingColorHexes = [],
  existingFontNames = [],
  onExtract,
}: GuidanceSectionProps) {
  const { t } = useLocale();
  const [draft, setDraft] = useState(value ?? "");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // 提取预览：指引里写了什么，按钮上直接说个数，用户点之前就知道会发生什么
  const pending = useMemo(() => {
    const parsed = parseGuidance(draft);
    const have = new Set(existingColorHexes.map((h) => h.toUpperCase()));
    const haveFont = new Set(existingFontNames);
    return {
      colors: parsed.colors.filter((c) => !have.has(c.hex.toUpperCase())),
      fonts: parsed.fonts.filter((f) => !haveFont.has(`${f.role} ${f.name}`) && !haveFont.has(f.name)),
    };
  }, [draft, existingColorHexes, existingFontNames]);

  const nothingToAdd = pending.colors.length === 0 && pending.fonts.length === 0;

  // Sync from parent when value changes externally
  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const flush = useCallback(
    (text: string) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const trimmed = text.trim();
      const newValue = trimmed || null;
      if (newValue !== value) {
        onSaveRef.current(newValue);
      }
    },
    [value],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newDraft = e.target.value;
      setDraft(newDraft);

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => flush(newDraft), DEBOUNCE_MS);
    },
    [flush],
  );

  const handleBlur = useCallback(() => {
    flush(draft);
  }, [flush, draft]);

  return (
      <section>
        <SectionHeader title={t("品牌指引")} />
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder={t("写下主色、底色、文字色、字体和气质。写清楚了，下面一键就能变成色板和字体卡。")}
          rows={4}
          className="w-full resize-none rounded-xl border bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-muted-foreground/60 transition-colors"
        />
        {onExtract ? (
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {nothingToAdd
                ? "指引里的颜色和字体都已经在下面了"
                : `指引里有 ${pending.colors.length} 个颜色、${pending.fonts.length} 个字体还没加进色板和字体表`}
            </p>
            <button
              type="button"
              disabled={nothingToAdd}
              onClick={() => onExtract(pending)}
              className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:border-muted-foreground/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("提取为资产")}
            </button>
          </div>
        ) : null}
      </section>
    );
  }
