"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";

interface Question {
  question: string;
  options: string[];
}

interface QuestionsCardProps {
  questions: Question[];
  context?: string | undefined;
  /**
   * True while the assistant reply is still streaming. The chat sidebar drops
   * sends during an active run, so options must wait instead of failing
   * silently on click.
   */
  disabled?: boolean | undefined;
  /** Send the picked answer back to the agent as the next user message. */
  onSend: (text: string) => void;
}

/**
 * Lovart-style multiple-choice question card: the agent asks before
 * generating; clicking an option submits it as the next message.
 *
 * Preset options are a starting point, not a constraint — every question also
 * takes a free-form answer, because a real brief rarely fits the four choices
 * the model guessed.
 */
export function QuestionsCard({
  questions,
  context,
  disabled,
  onSend,
}: QuestionsCardProps) {
  const { t } = useLocale();
  const [picked, setPicked] = useState<Record<number, string>>({});
  /** Only one free-form answer is open at a time, so a single ref can focus it. */
  const [openCustomQi, setOpenCustomQi] = useState<number | null>(null);
  const [customText, setCustomText] = useState<Record<number, string>>({});
  const customInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (openCustomQi !== null) customInputRef.current?.focus();
  }, [openCustomQi]);

  /**
   * 一题都不能少。
   *
   * 之前在每一题点选时就 onSend 一条消息，于是两题的需求确认会触发两轮对话：第一题
   * 一答完 agent 就开始"思考并回复"，第二题的按钮已经因为 isStreaming 变灰点不动。
   * 现在只在全部答完之后发一条合并消息，一轮完成确认。
   */
  const submit = (qi: number, option: string) => {
    const q = questions[qi];
    if (!q || picked[qi] || disabled) return;
    const next = { ...picked, [qi]: option };
    setPicked(next);
    const complete = questions.every((_, i) => Boolean(next[i]));
    if (!complete) return;
    onSend(questions.map((qq, i) => `${qq.question}：${next[i]}`).join("\n"));
  };

  const answered = questions.filter((_, qi) => picked[qi]).length;

  const submitCustom = (qi: number) => {
    const text = (customText[qi] ?? "").trim();
    if (!text) return;
    submit(qi, text);
  };

  return (
    <div className="w-full max-w-xl rounded-xl border-[0.5px] border-border bg-card p-3.5 shadow-card">
      <div className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-medium text-muted-foreground">
        <svg
          aria-hidden="true"
          className="h-3.5 w-3.5"
          viewBox="0 0 16 16"
          fill="currentColor"
        >
          <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 12.2A5.2 5.2 0 1 1 8 2.8a5.2 5.2 0 0 1 0 10.4zM7.25 5h1.5v1.5h-1.5V5zm0 3h1.5v3h-1.5V8z" />
        </svg>
        {t("生成前先确认几个问题")}
        {context ? ` · ${context}` : ""}
        <span className="ml-auto shrink-0 whitespace-nowrap text-xs font-normal text-muted-foreground/80">
          {answered}/{questions.length} · 答完自动发送
        </span>
      </div>
      <div className="space-y-3">
        {questions.map((q, qi) => {
          const done = picked[qi];
          const isCustom = openCustomQi === qi;
          return (
            <div key={qi}>
              <div className="mb-1.5 text-sm font-medium text-foreground">
                {q.question}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {q.options.map((opt) => {
                  const isPicked = done === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={disabled || !!done}
                      onClick={() => submit(qi, opt)}
                      className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                        isPicked
                          ? "border-accent bg-accent/20 text-accent-foreground"
                          : done || disabled
                            ? "border-border text-muted-foreground opacity-50"
                            : "border-border text-foreground hover:border-accent hover:text-accent-foreground cursor-pointer"
                      }`}
                    >
                      {/* 服务端 AI 返回的选项文案是中文原文；字典里有就翻，
                          没有就原样返回。发给服务端的仍是 opt 原文。 */}
                      {t(opt)}
                    </button>
                  );
                })}
                {!done && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setOpenCustomQi((prev) => (prev === qi ? null : qi))
                    }
                    className={`rounded-full border border-dashed px-3 py-1.5 text-xs transition-colors ${
                      disabled
                        ? "border-border text-muted-foreground opacity-50"
                        : "cursor-pointer border-border text-muted-foreground hover:border-accent hover:text-accent-foreground"
                    }`}
                  >
                    {isCustom ? t("收起") : t("自定义…")}
                  </button>
                )}
              </div>
              {isCustom && !done && (
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    ref={customInputRef}
                    value={customText[qi] ?? ""}
                    disabled={disabled}
                    placeholder={t("直接写你的想法，回车发送")}
                    onChange={(event) =>
                      setCustomText((prev) => ({
                        ...prev,
                        [qi]: event.target.value,
                      }))
                    }
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        submitCustom(qi);
                      }
                    }}
                    className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-accent"
                  />
                  <button
                    type="button"
                    disabled={disabled || !(customText[qi] ?? "").trim()}
                    onClick={() => submitCustom(qi)}
                    className="h-8 shrink-0 rounded-md border border-border px-3 text-xs text-foreground transition-colors hover:border-accent disabled:opacity-50"
                  >
                    {t("发送")}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {disabled && (
        <div className="mt-3 text-xs text-muted-foreground">
          {t("回复生成中，稍候即可点选")}
        </div>
      )}
      {Object.keys(picked).length > 0 && (
        <div className="mt-3 text-xs text-muted-foreground">
          已提交 {Object.keys(picked).length}/{questions.length} — Agent
          会据此继续
        </div>
      )}
    </div>
  );
}
