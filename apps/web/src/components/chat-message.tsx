"use client";

import { motion } from "framer-motion";
import React, { useMemo } from "react";

import { useLocale } from "@/lib/i18n";
import type { ContentBlock, ToolArtifact, ToolBlock } from "@loomic/shared";
import { ImagePill } from "./chat/image-lightbox";
import { MarkdownRenderer } from "./chat/markdown-renderer";
import { MentionPill } from "./chat/mention-pill";
import { QuestionsCard } from "./chat/questions-card";
import { ThinkingBlockView } from "./chat/thinking-block-view";
import { ToolBlockView } from "./chat/tool-block-view";

// Re-export types for backward compatibility with existing consumers
export type { ContentBlock, ToolArtifact };

/** @deprecated Use ToolBlock from @loomic/shared instead */
export type ToolActivity = ToolBlock;

/* ------------------------------------------------------------------ */
/*  ChatMessage                                                        */
/* ------------------------------------------------------------------ */

type ChatMessageProps = {
  canvasId?: string | undefined;
  onSend?: ((text: string) => void) | undefined;
  /** 重跑上一条用户消息。失败后用户最需要的入口，以前只有报错没有按钮。 */
  onRetry?: (() => void) | undefined;
  role: "user" | "assistant";
  contentBlocks: ContentBlock[];
  isStreaming?: boolean;
};

/**
 * Top-level chat message component.
 *
 * Memoized with a custom comparator: skips re-render when contentBlocks
 * reference and isStreaming flag are unchanged. During streaming, only the
 * actively-streaming message receives new contentBlocks arrays; all prior
 * messages keep the same reference and skip rendering entirely.
 *
 * Sub-components (MarkdownRenderer, ToolBlockView, ThinkingBlockView) are
 * each independently memoized for fine-grained update control.
 */
export const ChatMessage = React.memo(
  function ChatMessage({
    role,
    contentBlocks,
    isStreaming,
    canvasId,
    onSend,
    onRetry,
  }: ChatMessageProps) {
    const isUser = role === "user";

    if (isUser) {
      return <UserMessage contentBlocks={contentBlocks} />;
    }

    return (
      <AssistantMessage
        contentBlocks={contentBlocks}
        isStreaming={isStreaming ?? false}
        canvasId={canvasId}
        onSend={onSend}
      />
    );
  },
  (prev, next) => {
    // Custom comparator: referential equality on contentBlocks is sufficient
    // because updateSessionMessages always creates a new array when content changes
    return (
      prev.role === next.role &&
      prev.contentBlocks === next.contentBlocks &&
      prev.isStreaming === next.isStreaming &&
      prev.canvasId === next.canvasId &&
      prev.onSend === next.onSend &&
      prev.onRetry === next.onRetry
    );
  },
);

/* ------------------------------------------------------------------ */
/*  UserMessage                                                        */
/* ------------------------------------------------------------------ */

const UserMessage = React.memo(function UserMessage({
  contentBlocks,
}: {
  contentBlocks: ContentBlock[];
}) {
  // Categorize blocks once per render
  const { text, imageBlocks, mentionBlocks } = useMemo(() => {
    const textParts: string[] = [];
    const images: ContentBlock[] = [];
    const mentions: ContentBlock[] = [];

    for (const block of contentBlocks) {
      if (block.type === "text") {
        textParts.push(block.text);
      } else if (block.type === "image") {
        images.push(block);
      } else if (block.type === "mention") {
        mentions.push(block);
      }
    }

    return {
      text: textParts.join(""),
      imageBlocks: images,
      mentionBlocks: mentions,
    };
  }, [contentBlocks]);

  return (
    <motion.div
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="flex w-full flex-col items-end gap-2 pl-10"
    >
      {text && (
        <div className="inline-block rounded-xl bg-muted px-3 py-2.5 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-foreground">
          <span className="cursor-text select-text [word-break:break-word]">
            {text}
          </span>
          {mentionBlocks.length > 0 && (
            <span className="inline">
              {mentionBlocks.map((block, idx) => (
                <MentionPill
                  key={idx}
                  label={(block as { label: string }).label}
                  kind={
                    (
                      block as {
                        mentionType: "image-model" | "brand-kit-asset";
                      }
                    ).mentionType
                  }
                />
              ))}
            </span>
          )}
          {imageBlocks.length > 0 && (
            <span className="inline">
              {imageBlocks.map((block, idx) => (
                <ImagePill
                  key={idx}
                  src={(block as { url: string }).url}
                  name={(block as { name?: string }).name ?? `image-${idx + 1}`}
                />
              ))}
            </span>
          )}
        </div>
      )}
      {!text && (imageBlocks.length > 0 || mentionBlocks.length > 0) && (
        <div className="inline-block rounded-xl bg-muted px-3 py-2.5">
          {mentionBlocks.map((block, idx) => (
            <MentionPill
              key={`mention-${idx}`}
              label={(block as { label: string }).label}
              kind={
                (
                  block as {
                    mentionType: "image-model" | "brand-kit-asset";
                  }
                ).mentionType
              }
            />
          ))}
          {imageBlocks.map((block, idx) => (
            <ImagePill
              key={idx}
              src={(block as { url: string }).url}
              name={(block as { name?: string }).name ?? `image-${idx + 1}`}
            />
          ))}
        </div>
      )}
    </motion.div>
  );
});

/* ------------------------------------------------------------------ */
/*  ask_user_questions payload resolution                               */
/* ------------------------------------------------------------------ */

const ASK_QUESTIONS_TOOL = "ask_user_questions";
// propose_plan 复用提问卡的数据结构（questions + options）。以前前端只认
// ask_user_questions，于是"出图前必须让用户确认"这一步既不显示卡片也不显示按钮，
// 用户屏幕上什么都没有，agent 却在等 —— 成本闸门变成了黑洞。
const PLAN_TOOL = "propose_plan";
const QUESTION_TOOLS = new Set([ASK_QUESTIONS_TOOL, PLAN_TOOL]);

type AskQuestion = { question: string; options: string[] };
type AskQuestionsPayload = { questions: AskQuestion[]; context?: string };

/** Parse a value that may be a JSON string; returns null when unparseable. */
function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Normalize one candidate payload into questions, or null when it has none. */
function normalizeQuestions(value: unknown): AskQuestionsPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as { questions?: unknown; context?: unknown };
  if (!Array.isArray(payload.questions)) return null;

  const questions: AskQuestion[] = [];
  for (const item of payload.questions) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as { question?: unknown; options?: unknown };
    if (typeof candidate.question !== "string" || !candidate.question.trim()) {
      continue;
    }
    if (!Array.isArray(candidate.options)) continue;
    const options = candidate.options.filter(
      (opt): opt is string => typeof opt === "string" && opt.trim().length > 0,
    );
    if (options.length === 0) continue;
    questions.push({ question: candidate.question, options });
  }
  if (questions.length === 0) return null;

  return {
    questions,
    ...(typeof payload.context === "string" && payload.context.trim()
      ? { context: payload.context }
      : {}),
  };
}

/**
 * Resolve the clarifying-questions payload carried by an ask_user_questions
 * tool block.
 *
 * LangChain trace payloads expose the tool's single argument as a JSON string
 * nested under `input`, so a live `tool.started` block holds
 * `{ input: { input: '{"questions":[...]}' } }` instead of a flat
 * `{ questions: [...] }`. The tool result carries the same questions under
 * `output` (`{ summary, questions }`), which also covers persisted messages.
 * Accept all three shapes so the card never silently disappears.
 */
function readAskQuestions(block: ToolBlock): AskQuestionsPayload | null {
  const input = block.input as Record<string, unknown> | undefined;
  const output = block.output as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    input,
    parseMaybeJson(input?.input),
    output,
    parseMaybeJson(output?.output),
  ];
  for (const candidate of candidates) {
    const parsed = normalizeQuestions(candidate);
    if (parsed) return parsed;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  AssistantMessage                                                    */
/* ------------------------------------------------------------------ */

const AssistantMessage = React.memo(function AssistantMessage({
  contentBlocks,
  isStreaming,
  canvasId,
  onSend,
  onRetry,
}: {
  contentBlocks: ContentBlock[];
  isStreaming: boolean;
  canvasId?: string | undefined;
  onSend?: ((text: string) => void) | undefined;
  onRetry?: (() => void) | undefined;
}) {
  const { t } = useLocale();
  // Find the last text block index for streaming cursor placement
  const lastTextIdx = useMemo(() => {
    for (let i = contentBlocks.length - 1; i >= 0; i--) {
      if (contentBlocks[i]!.type === "text") return i;
    }
    return -1;
  }, [contentBlocks]);

  // Show thinking indicator when streaming but no content has arrived yet
  const hasContent = useMemo(
    () =>
      contentBlocks.some(
        (b) =>
          (b.type === "text" && b.text.length > 0) ||
          b.type === "tool" ||
          b.type === "thinking",
      ),
    [contentBlocks],
  );

  const showThinking = isStreaming && !hasContent;

  // Only generation results belong in the chat. Internal homework
  // (read_file / list_dir / skill lookups ...) stays invisible.
  // ask_user_questions renders its own interactive card, so it counts as
  // visible content too.
  const isResultTool = (name?: string) =>
    name === "generate_image" ||
    name === "generate_video" ||
    name === "load_skills" ||
    QUESTION_TOOLS.has(name ?? "");
  const visibleToolCount = contentBlocks.filter(
    (b) => b.type === "tool" && isResultTool(b.toolName),
  ).length;
  const nothingVisible =
    !showThinking &&
    contentBlocks.every((b) =>
      b.type === "text"
        ? b.text.trim().length === 0
        : b.type === "tool"
          ? !isResultTool(b.toolName)
          : false,
    );

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="flex w-full flex-col gap-2 pr-10"
    >
      {showThinking && (
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <span>{"\u601d\u8003\u4e2d"}</span>
          <span
            className="inline-block h-1 w-1 rounded-full bg-muted-foreground animate-bounce-dot"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="inline-block h-1 w-1 rounded-full bg-muted-foreground animate-bounce-dot"
            style={{ animationDelay: "150ms" }}
          />
          <span
            className="inline-block h-1 w-1 rounded-full bg-muted-foreground animate-bounce-dot"
            style={{ animationDelay: "300ms" }}
          />
        </div>
      )}
      {contentBlocks.map((block, idx) => {
        if (block.type === "thinking") {
          return (
            <ThinkingBlockView
              key={`thinking-${idx}`}
              thinking={block.thinking}
              isStreaming={isStreaming && idx === contentBlocks.length - 1}
            />
          );
        }

        if (block.type === "text") {
          const showCursor = isStreaming && idx === lastTextIdx;
          return (
            <MarkdownRenderer
              key={idx}
              text={block.text}
              showCursor={showCursor}
            />
          );
        }

        if (block.type === "tool") {
          // Lovart-style clarifying questions — interactive card, pick = send.
          if (QUESTION_TOOLS.has(block.toolName ?? "") && onSend) {
            const ask = readAskQuestions(block);
            if (ask) {
              return (
                <QuestionsCard
                  key={block.toolCallId}
                  questions={ask.questions}
                  context={ask.context}
                  disabled={isStreaming}
                  onSend={onSend}
                />
              );
            }
            return null;
          }
          if (!isResultTool(block.toolName)) return null;
          return (
            <ToolBlockView
              key={block.toolCallId}
              block={block}
              canvasId={canvasId}
              stale={!isStreaming}
            />
          );
        }

        // ImageBlock -- skip in assistant messages (user-side only)
        return null;
      })}
      {nothingVisible && (
        <div className="text-xs text-muted-foreground">{t("✓ 已完成")}</div>
      )}
      {/* 重试入口。以前失败后屏幕上只有一句道歉，没有任何按钮 ——
          用户只能自己重新描述一遍需求，等于把上下文丢了。
          现在直接把上一条用户消息重发一次。 */}
      {!isStreaming && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 flex w-fit items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={t("重发上一条消息")}
        >
          <svg
            aria-hidden="true"
            className="h-3 w-3"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <path d="M2.5 8a5.5 5.5 0 1 1 1.6 3.9" />
            <path d="M2 4.5V8h3.5" />
          </svg>
          {t("重试")}
        </button>
      )}
    </motion.div>
  );
});
