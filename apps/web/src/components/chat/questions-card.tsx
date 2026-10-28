"use client";

import { useState } from "react";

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
 */
export function QuestionsCard({
  questions,
  context,
  disabled,
  onSend,
}: QuestionsCardProps) {
  const [picked, setPicked] = useState<Record<number, string>>({});

  const submit = (qi: number, option: string) => {
    const q = questions[qi];
    if (!q || picked[qi] || disabled) return;
    setPicked((p) => ({ ...p, [qi]: option }));
    onSend(`${q.question}：${option}`);
  };

  return (
    <div className="w-full max-w-xl rounded-xl border-[0.5px] border-border bg-card p-3.5 shadow-card">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 12.2A5.2 5.2 0 1 1 8 2.8a5.2 5.2 0 0 1 0 10.4zM7.25 5h1.5v1.5h-1.5V5zm0 3h1.5v3h-1.5V8z" />
        </svg>
        生成前先确认几个问题
        {context ? ` · ${context}` : ""}
      </div>
      <div className="space-y-3">
        {questions.map((q, qi) => (
          <div key={qi}>
            <div className="mb-1.5 text-sm font-medium text-foreground">
              {q.question}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {q.options.map((opt) => {
                const done = picked[qi];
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
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {disabled && (
        <div className="mt-3 text-[11px] text-muted-foreground">
          回复生成中，稍候即可点选
        </div>
      )}
      {Object.keys(picked).length > 0 && (
        <div className="mt-3 text-[11px] text-muted-foreground">
          已提交 {Object.keys(picked).length}/{questions.length} — Agent
          会据此继续
        </div>
      )}
    </div>
  );
}
