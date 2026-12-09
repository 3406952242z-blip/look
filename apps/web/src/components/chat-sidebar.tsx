"use client";

import { useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ContentBlock,
  ImageArtifact,
  ImageGenerationPreference,
  MessageMention,
  StreamEvent,
  VideoArtifact,
  VideoGenerationPreference,
} from "@loomic/shared";
import { useAgentModel } from "../hooks/use-agent-model";
import { useBreakpoint } from "../hooks/use-breakpoint";
import { mapServerMessages, useChatSessions } from "../hooks/use-chat-sessions";
import { useChatStream } from "../hooks/use-chat-stream";
import {
  INITIAL_AGENT_MODEL_KEY,
  INITIAL_ATTACHMENTS_KEY,
  INITIAL_IMAGE_GENERATION_PREFERENCE_KEY,
} from "../hooks/use-create-project";
import type { ReadyAttachment } from "../hooks/use-image-attachments";
import { useImageAttachments } from "../hooks/use-image-attachments";
import { useImageModelPreference } from "../hooks/use-image-model-preference";
import { useVideoModelPreference } from "../hooks/use-video-model-preference";
import type { WebSocketHandle } from "../hooks/use-websocket";
import { fetchBrandKit } from "../lib/brand-kit-api";
import { claimDailyCredits } from "../lib/credits-api";
import {
  type SkillDraft,
  createSkill,
  distillSkillFromSession,
  fetchImageModels,
  fetchMessages,
  fetchWorkspaceSkills,
  installSkill,
  saveMessage,
} from "../lib/server-api";
import type { CanvasSelectedElement } from "./canvas-editor";
import {
  type BrandKitMentionItem,
  type CanvasImageItem,
  type ImageModelMentionItem,
  MessageMentionPicker,
  type MessageMentionPickerItem,
  type SkillMentionItem,
} from "./canvas-image-picker";
import { ChatInput } from "./chat-input";
import { ChatMessage } from "./chat-message";
import { ChatSkills, describeSkill, sortSkills } from "./chat-skills";
import { CreditInsufficientDialog } from "./credits/credit-insufficient-dialog";
import { useTierLimitToast } from "./credits/tier-limit-toast";
import { ErrorBoundary } from "./error-boundary";
import { SessionSelector } from "./session-selector";
import { CreateSkillDialog } from "./skills/create-skill-dialog";
import { useToast } from "./toast";

type ChatSidebarProps = {
  accessToken: string;
  canvasId: string;
  open: boolean;
  onToggle: () => void;
  onImageGenerated?: (artifact: ImageArtifact) => void;
  onVideoGenerated?: (artifact: VideoArtifact) => void;
  onCanvasSync?: () => void;
  /** Called for every stream event — used by job fallback polling to detect timed-out jobs */
  onStreamEvent?: (event: StreamEvent) => void;
  initialPrompt?: string | undefined;
  initialSessionId?: string | undefined;
  onSessionChange?: (sessionId: string) => void;
  onRequestCanvasImages?: () => CanvasImageItem[];
  currentBrandKitId?: string | null;
  ws: WebSocketHandle;
  selectedCanvasElements?: CanvasSelectedElement[];
};

export function ChatSidebar({
  accessToken,
  canvasId,
  open,
  onToggle,
  onImageGenerated,
  onVideoGenerated,
  onCanvasSync,
  onStreamEvent,
  initialPrompt,
  initialSessionId,
  onSessionChange,
  onRequestCanvasImages,
  currentBrandKitId,
  ws,
  selectedCanvasElements,
}: ChatSidebarProps) {
  const breakpoint = useBreakpoint();
  const isOverlay = breakpoint !== "desktop";

  // ── Session & message management (extracted hook with LRU cache) ──
  const {
    sessions,
    activeSessionId,
    activeSessionIdRef,
    messages,
    messagesRef,
    setMessages,
    sessionsLoading,
    messagesLoading,
    streaming,
    setStreaming,
    updateSessionMessages,
    handleSelectSession,
    handleNewChat,
    handleDeleteSession,
    autoTitleSession,
    reloadMessages,
    accessTokenRef,
  } = useChatSessions({
    canvasId,
    accessToken,
    initialSessionId,
    onSessionChange,
  });

  // 给跨面板监听器用的"当前是否在流式"快照：监听器只在挂载时绑一次，
  // 直接读 state 会永远是初始值。
  const streamingRef = useRef(streaming);
  // handleSend 在下面才声明，监听器又必须在挂载时绑一次 —— 用 ref 打通，避免 TDZ
  const handleSendRef = useRef<((text: string) => void) | null>(null);
  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  // ── Stream event handler (extracted hook, shared between send & reconnect) ──
  const { applyStreamEvent } = useChatStream(updateSessionMessages);

  // ── Mention & attachment state ──
  const [atQuery, setAtQuery] = useState<string | null>(null);
  const [messageMentions, setMessageMentions] = useState<MessageMention[]>([]);
  // The empty-state grid disappears after the first message; the composer keeps a
  // skill entry so a workflow can be attached mid-conversation too.
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  // Distilled skill: the draft comes from the server, the user confirms it here.
  const [distillBusy, setDistillBusy] = useState(false);
  const [distillDraft, setDistillDraft] = useState<SkillDraft | null>(null);
  const [brandKitMentionItems, setBrandKitMentionItems] = useState<
    BrandKitMentionItem[]
  >([]);
  const [imageModelMentionItems, setImageModelMentionItems] = useState<
    ImageModelMentionItem[]
  >([]);
  const [skillMentionItems, setSkillMentionItems] = useState<
    SkillMentionItem[]
  >([]);
  const [creditDialog, setCreditDialog] = useState<{
    open: boolean;
    currentBalance: number;
    requiredAmount: number;
    plan: string;
    dailyClaimed: boolean;
  } | null>(null);
  const chatInputRef = useRef<import("./chat-input").ChatInputHandle>(null);

  const initialPromptSent = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef(false);
  const { t } = useLocale();
  // Current agent run id (component scope) so the input's stop button can
  // cancel a streaming response at any time.
  const currentRunIdRef = useRef("");
  const messageMentionsRef = useRef(messageMentions);
  messageMentionsRef.current = messageMentions;
  const selectedCanvasElementsRef = useRef(selectedCanvasElements);
  selectedCanvasElementsRef.current = selectedCanvasElements;
  const prevConnectedRef = useRef(false);

  const {
    attachments: imageAttachments,
    addFiles,
    addCanvasRef,
    retryUpload,
    removeAttachment,
    clearAll: clearAttachments,
    isUploading,
    readyAttachments,
  } = useImageAttachments(accessToken);

  const { activeImageGenerationPreference } = useImageModelPreference();
  const activeImageGenerationPreferenceRef = useRef(
    activeImageGenerationPreference,
  );
  activeImageGenerationPreferenceRef.current = activeImageGenerationPreference;

  const { activeVideoGenerationPreference } = useVideoModelPreference();
  const activeVideoGenerationPreferenceRef = useRef(
    activeVideoGenerationPreference,
  );
  activeVideoGenerationPreferenceRef.current = activeVideoGenerationPreference;

  const { model: agentModel } = useAgentModel();
  const agentModelRef = useRef(agentModel);
  agentModelRef.current = agentModel;

  const { showTierLimit } = useTierLimitToast();
  const { toast: showToast } = useToast();

  // ── Sidebar resize ──
  const SIDEBAR_MIN = 300;
  const SIDEBAR_MAX = 600;
  const SIDEBAR_KEYBOARD_STEP = 20;
  const [sidebarWidth, setSidebarWidth] = useState(372);
  const isResizing = useRef(false);

  const clampWidth = useCallback(
    (w: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)),
    [],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isResizing.current = true;
      const startX = e.clientX;
      const startWidth = sidebarWidth;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!isResizing.current) return;
        const delta = startX - moveEvent.clientX;
        setSidebarWidth(clampWidth(startWidth + delta));
      };

      const handleMouseUp = () => {
        isResizing.current = false;
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [sidebarWidth, clampWidth],
  );

  // Touch support for resize handle (mobile / tablet)
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      isResizing.current = true;
      const startX = touch.clientX;
      const startWidth = sidebarWidth;

      const handleTouchMove = (moveEvent: TouchEvent) => {
        if (!isResizing.current) return;
        const t = moveEvent.touches[0];
        if (!t) return;
        moveEvent.preventDefault(); // prevent scroll during resize
        const delta = startX - t.clientX;
        setSidebarWidth(clampWidth(startWidth + delta));
      };

      const handleTouchEnd = () => {
        isResizing.current = false;
        document.removeEventListener("touchmove", handleTouchMove);
        document.removeEventListener("touchend", handleTouchEnd);
        document.removeEventListener("touchcancel", handleTouchEnd);
      };

      document.addEventListener("touchmove", handleTouchMove, {
        passive: false,
      });
      document.addEventListener("touchend", handleTouchEnd);
      document.addEventListener("touchcancel", handleTouchEnd);
    },
    [sidebarWidth, clampWidth],
  );

  // Keyboard support for resize handle (ArrowLeft/ArrowRight)
  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSidebarWidth((prev) => clampWidth(prev + SIDEBAR_KEYBOARD_STEP));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setSidebarWidth((prev) => clampWidth(prev - SIDEBAR_KEYBOARD_STEP));
      }
    },
    [clampWidth],
  );

  // ── Auto-scroll to bottom ──
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // ── Fetch image models for @mention picker ──
  useEffect(() => {
    let cancelled = false;

    fetchImageModels()
      .then((data) => {
        if (cancelled) return;
        setImageModelMentionItems(
          data.models.map((model) => ({
            kind: "image-model",
            id: model.id,
            label: model.displayName,
            description: model.description,
            ...(model.iconUrl ? { iconUrl: model.iconUrl } : {}),
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setImageModelMentionItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch enabled workspace skills for @ mention
  const reloadWorkspaceSkills = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await fetchWorkspaceSkills(accessToken);
      const allSkills = data.skills ?? [];
      setSkillMentionItems(
        allSkills
          .filter((s) => s.enabled)
          .map((s) => ({
            kind: "skill" as const,
            id: s.id,
            label: s.name,
            slug: s.slug,
            description: s.description,
          })),
      );
    } catch (err) {
      console.error("[chat-sidebar] Failed to load workspace skills:", err);
      setSkillMentionItems([]);
    }
  }, [accessToken]);

  useEffect(() => {
    void reloadWorkspaceSkills();
  }, [reloadWorkspaceSkills]);

  // ── Fetch brand kit items for @mention picker ──
  useEffect(() => {
    if (!currentBrandKitId) {
      setBrandKitMentionItems([]);
      return;
    }

    let cancelled = false;
    fetchBrandKit(accessTokenRef.current, currentBrandKitId)
      .then((kit) => {
        if (cancelled) return;
        setBrandKitMentionItems(
          kit.assets.map((asset) => ({
            kind: "brand-kit-asset" as const,
            id: asset.id,
            label: asset.display_name,
            assetType: asset.asset_type,
            textContent: asset.text_content,
            fileUrl: asset.file_url,
            thumbnailUrl:
              asset.asset_type === "logo" || asset.asset_type === "image"
                ? asset.file_url
                : null,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setBrandKitMentionItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, [currentBrandKitId, accessTokenRef]);

  // ── Send message ──
  /**
   * 接收其它面板发来的"替我问一句"请求（目前是分享面板的「转成改稿」）。
   *
   * 流式生成中不接：一轮回答还没完，再叠一条只会让两轮互相打断 ——
   * 宁可明确告诉用户稍后点，也不要静默丢消息。
   */
  useEffect(() => {
    const onSendRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      const text = detail?.text?.trim();
      if (!text) return;
      if (streamingRef.current) {
        showToast("回复生成中，稍后再点一次", "error");
        return;
      }
      handleSendRef.current?.(text);
    };
    window.addEventListener("look:send-message", onSendRequest);
    return () => window.removeEventListener("look:send-message", onSendRequest);
  }, [showToast]);

  const handleSend = useCallback(
    async (
      text: string,
      attachmentsOverride?: ReadyAttachment[],
      imageGenerationPreferenceOverride?: ImageGenerationPreference,
      mentionsOverride?: MessageMention[],
    ) => {
      const currentSessionId = activeSessionIdRef.current;
      if (streaming || !currentSessionId) return;

      // Merge explicitly-attached images with auto-sensed canvas selection images
      let currentAttachments = attachmentsOverride ?? readyAttachments;
      const selectedEls = selectedCanvasElementsRef.current ?? [];
      const selectedImageEls = selectedEls.filter(
        (el) =>
          el.type === "image" && el.fileId && (el.storageUrl || el.dataUrl),
      );
      if (selectedImageEls.length > 0 && !attachmentsOverride) {
        const existingIds = new Set(currentAttachments.map((a) => a.assetId));
        const selectionAttachments: ReadyAttachment[] = selectedImageEls
          .filter((el) => !existingIds.has(el.id))
          .map((el) => ({
            assetId: el.id,
            url: el.storageUrl ?? el.dataUrl!,
            mimeType: "image/png",
            source: "canvas-ref" as const,
            name: `Canvas selection ${el.id.slice(0, 6)}`,
          }));
        if (selectionAttachments.length > 0) {
          currentAttachments = [...currentAttachments, ...selectionAttachments];
        }
      }
      const currentImageGenerationPreference =
        imageGenerationPreferenceOverride ??
        activeImageGenerationPreferenceRef.current;
      const currentVideoGenerationPreference =
        activeVideoGenerationPreferenceRef.current;
      const currentMentions = mentionsOverride ?? messageMentionsRef.current;
      const lineageParentIds = [
        ...new Set([
          ...selectedEls.map((element) => element.id),
          ...currentAttachments.map((attachment) => attachment.assetId),
        ]),
      ];

      // Add user message locally
      const imageBlocks: ContentBlock[] = currentAttachments.map((a) => ({
        type: "image" as const,
        assetId: a.assetId,
        url: a.url,
        mimeType: a.mimeType,
        source: a.source,
        ...(a.name ? { name: a.name } : {}),
      }));
      const mentionBlocks: ContentBlock[] = currentMentions.map((mention) =>
        mention.mentionType === "skill"
          ? {
              type: "mention" as const,
              mentionType: "skill" as const,
              id: mention.id,
              label: mention.label,
              slug: mention.slug,
            }
          : mention.mentionType === "image-model"
            ? {
                type: "mention" as const,
                mentionType: "image-model" as const,
                id: mention.id,
                label: mention.label,
              }
            : mention.mentionType === "canvas-element"
              ? {
                  type: "mention" as const,
                  mentionType: "canvas-element" as const,
                  id: mention.id,
                  label: mention.label,
                  ...(mention.elementType
                    ? { elementType: mention.elementType }
                    : {}),
                }
              : {
                  type: "mention" as const,
                  mentionType: "brand-kit-asset" as const,
                  id: mention.id,
                  label: mention.label,
                  assetType: mention.assetType,
                  ...(mention.textContent !== undefined
                    ? { textContent: mention.textContent }
                    : {}),
                  ...(mention.fileUrl !== undefined
                    ? { fileUrl: mention.fileUrl }
                    : {}),
                },
      );
      const userMsg = {
        id: `user-${Date.now()}`,
        role: "user" as const,
        contentBlocks: [
          { type: "text" as const, text },
          ...mentionBlocks,
          ...imageBlocks,
        ],
      };
      updateSessionMessages(currentSessionId, (prev) => [...prev, userMsg]);

      // Persist user message (fire-and-forget)
      saveMessage(accessTokenRef.current, currentSessionId, {
        role: "user",
        content: text,
        contentBlocks: [
          { type: "text" as const, text },
          ...mentionBlocks,
          ...imageBlocks,
        ],
      }).catch((err) =>
        console.error("[chat] Failed to save user message:", err),
      );

      // Auto-title from first user message
      autoTitleSession(text);

      // Create assistant placeholder
      const assistantId = `assistant-${Date.now()}`;
      updateSessionMessages(currentSessionId, (prev) => [
        ...prev,
        { id: assistantId, role: "assistant" as const, contentBlocks: [] },
      ]);
      setStreaming(true);
      abortRef.current = false;

      let streamSettled = false;
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      let settleTimer: ReturnType<typeof setInterval> | undefined;

      try {
        const perf = {
          t0Send: performance.now(),
          tAck: 0,
          tFirstToken: 0,
          gotFirstToken: false,
        };

        let resolveStream: () => void;
        const streamDone = new Promise<void>((r) => {
          resolveStream = r;
        });

        // 终态事件是唯一出口，而它依赖一条可能已经断掉的 WebSocket：
        // 断线后 run.completed 永远不来 → streaming 永远 true → 输入框永久禁用、
        // onEvent 监听器也不清理。这里放一个看门狗兜底。
        //
        // 但它不能只盯"有没有 StreamEvent"：出图这种长工具调用本身就要 40 秒以上，
        // 中途服务端只有每 15 秒一帧 keep-alive，没有任何业务事件。所以订阅
        // ws.onActivity（任何帧都算活着）来喂它，阈值也提到 180 秒——
        // 真正断线时 socket 自己会断，这个兜底只管"连得上但一声不响"的病态情况。
        const armWatchdog = () => {
          if (watchdog) clearTimeout(watchdog);
          watchdog = setTimeout(() => {
            if (streamSettled) return;
            console.warn(
              "[stream] no activity for 180s — closing this run locally",
            );
            updateSessionMessages(currentSessionId, (prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                // 两个都要做：
                //   1. 把仍标着 running 的工具块关掉 —— 图可能已经落到画布上了，
                //      卡片却还写着"生成中"，用户以为它在跑；
                //   2. 只有在整条消息一个字都没有时才补一句说明，避免覆盖已有回答。
                const closed = m.contentBlocks.map((b) =>
                  b.type === "tool" && b.status === "running"
                    ? {
                        ...b,
                        status: "completed" as const,
                        outputSummary:
                          "结果可能已经落到画布上了（连接中断，没收到完成确认）。刷新画布确认；没有的话再发一次。",
                      }
                    : b,
                );
                const hasText = closed.some(
                  (b) =>
                    b.type === "text" &&
                    "text" in b &&
                    b.text.trim().length > 0,
                );
                return {
                  ...m,
                  contentBlocks: hasText
                    ? closed
                    : [
                        ...closed,
                        {
                          type: "text" as const,
                          text: "连接中断，这次回复没有完成。内容可能已保存，可以刷新页面确认后重新发送。",
                        },
                      ],
                };
              }),
            );
            resolveStream();
          }, 180_000);
        };
        armWatchdog();

        // 二级兜底：上面那个看门狗只认「有没有入站帧」，而服务端每 15 秒一帧
        // keep-alive 会一直喂它 —— 业务事件丢了（WS 半死、这端的 runId 没接上）
        // 它也永远不触发，界面就永久卡在「思考中」，输入框一直禁用。
        // 这条只认结果：run 结束前不会往库里写 assistant 消息，所以一旦查出
        // run 开始之后的 assistant 消息，就说明这轮已经结束，本地收尾。
        const runStartedAt = Date.now();
        settleTimer = setInterval(() => {
          if (streamSettled) return;
          void (async () => {
            try {
              const res = await fetchMessages(
                accessTokenRef.current,
                currentSessionId,
              );
              const persisted = res.messages.some(
                (m) =>
                  m.role === "assistant" &&
                  m.content.trim() !== "" &&
                  new Date(m.createdAt).getTime() >= runStartedAt - 5_000,
              );
              if (!persisted) return;
              console.warn("[stream] run 已落库但没收到终态事件 — 本地收尾");
              await reloadMessages(currentSessionId);
              resolveStream();
            } catch {
              /* 下一轮再试 */
            }
          })();
        }, 20_000);

        // 服务端每 15 秒发一帧 keep-alive；任何入站帧都重置看门狗
        const stopActivity = ws.onActivity(() => {
          if (!streamSettled) armWatchdog();
        });

        const runIdRef = { current: "" };

        const cleanup = ws.onEvent((event) => {
          if (!runIdRef.current || event.runId !== runIdRef.current) return;
          armWatchdog();
          if (abortRef.current) {
            resolveStream();
            return;
          }

          // Track first token timing
          if (!perf.gotFirstToken && event.type === "message.delta") {
            perf.tFirstToken = performance.now();
            perf.gotFirstToken = true;
            console.log(
              `[perf] send → first token: ${(perf.tFirstToken - perf.t0Send).toFixed(0)}ms` +
                ` (ack→token: ${(perf.tFirstToken - perf.tAck).toFixed(0)}ms)`,
            );
          }

          // Billing error: route to appropriate UI, run.canceled will follow
          if (event.type === "billing.error") {
            if (event.code === "insufficient_credits") {
              setCreditDialog({
                open: true,
                currentBalance: event.currentBalance ?? 0,
                requiredAmount: event.requiredAmount ?? 0,
                plan: event.plan ?? "free",
                dailyClaimed: event.dailyClaimed ?? false,
              });
            } else {
              // model_not_accessible, resolution_not_allowed, concurrency_limit
              showTierLimit({ code: event.code, message: event.message });
            }
          }

          // Apply event to messages (single source of truth — shared with reconnect)
          applyStreamEvent(event, assistantId, currentSessionId);

          // Forward event to parent for fallback job polling (timed-out generation recovery)
          onStreamEvent?.(event);

          // Fire canvas insertion callbacks for image/video artifacts.
          // Skip if the backend already inserted the element (elementId in output).
          const backendInserted =
            event.type === "tool.completed" &&
            event.output &&
            typeof (event.output as Record<string, unknown>).elementId ===
              "string";
          if (
            event.type === "tool.completed" &&
            event.artifacts &&
            event.toolName !== "screenshot_canvas" &&
            !backendInserted
          ) {
            for (const artifact of event.artifacts) {
              if (artifact.type === "image" && onImageGenerated) {
                onImageGenerated(artifact as ImageArtifact);
              }
              if (artifact.type === "video" && onVideoGenerated) {
                onVideoGenerated(artifact as VideoArtifact);
              }
            }
          }

          if (event.type === "canvas.sync" && onCanvasSync) {
            onCanvasSync();
          }

          // Preview model hint: suggest switching when run fails
          if (event.type === "run.failed") {
            const currentModel = agentModelRef.current ?? "";
            if (currentModel.includes("preview")) {
              showToast(
                "当前 Preview 模型请求不稳定，建议切换模型后重试",
                "error",
              );
            }
          }

          if (
            event.type === "run.completed" ||
            event.type === "run.failed" ||
            event.type === "run.canceled"
          ) {
            // Backstop: if a tool block is still "running" when the run ends
            // (upstream rejection + lost feedback used to leave it there
            // forever, showing an endless "generating..." card), close it out.
            updateSessionMessages(currentSessionId, (prev) =>
              prev.map((m) => ({
                ...m,
                contentBlocks: m.contentBlocks.map((b) =>
                  b.type === "tool" && b.status === "running"
                    ? {
                        ...b,
                        status: "completed" as const,
                        outputSummary:
                          "生成未完成（上游拒绝或超时）——请重试，或换一个模型/描述再试。",
                      }
                    : b,
                ),
              })),
            );
            streamSettled = true;
            if (watchdog) clearTimeout(watchdog);
            resolveStream();
          }
        });

        // Start run via WebSocket
        const runId = await new Promise<string>((resolve, reject) => {
          const timeout = setTimeout(() => {
            cleanup();
            stopActivity();
            stopActivity();
            reject(new Error("WebSocket ack timeout — connection may be down"));
          }, 10_000);

          ws.startRun(
            {
              sessionId: currentSessionId,
              conversationId: canvasId,
              prompt: text,
              canvasId,
              accessToken: accessTokenRef.current,
              ...(currentAttachments.length > 0
                ? { attachments: currentAttachments }
                : {}),
              ...(currentMentions.length > 0
                ? { mentions: currentMentions }
                : {}),
              ...(currentImageGenerationPreference
                ? {
                    imageGenerationPreference: currentImageGenerationPreference,
                  }
                : {}),
              ...(currentVideoGenerationPreference
                ? {
                    videoGenerationPreference: currentVideoGenerationPreference,
                  }
                : {}),
              ...(agentModelRef.current
                ? { model: agentModelRef.current }
                : {}),
              ...(lineageParentIds.length > 0
                ? { parentElementIds: lineageParentIds }
                : {}),
            },
            (ack) => {
              clearTimeout(timeout);
              perf.tAck = performance.now();
              console.log(
                `[perf] send → ack: ${(perf.tAck - perf.t0Send).toFixed(0)}ms`,
              );
              const id = ack.payload.runId as string;
              runIdRef.current = id;
              currentRunIdRef.current = id;
              resolve(id);
            },
          );
        });
        clearAttachments();
        setMessageMentions([]);

        await streamDone;
        cleanup();
      } catch {
        updateSessionMessages(currentSessionId, (prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            const hasText = m.contentBlocks.some((b) => b.type === "text");
            if (hasText) return m;
            return {
              ...m,
              contentBlocks: [
                ...m.contentBlocks,
                { type: "text" as const, text: "Failed to get response." },
              ],
            };
          }),
        );
      } finally {
        // The attachments were already handed to startRun — always clear the
        // composer, otherwise a slow/failed ack leaves stale images behind.
        clearAttachments();
        setMessageMentions([]);
        setStreaming(false);
        // 无论正常结束、失败还是看门狗收尾，都要把定时器清掉，避免它在下一轮
        // 发送时把上一轮的 run 当成"失联"再收尾一次。
        if (watchdog) {
          clearTimeout(watchdog);
          watchdog = undefined;
        }
        if (settleTimer) {
          clearInterval(settleTimer);
          settleTimer = undefined;
        }
        streamSettled = true;
      }
    },
    [
      streaming,
      canvasId,
      applyStreamEvent,
      updateSessionMessages,
      reloadMessages,
      onImageGenerated,
      onVideoGenerated,
      onCanvasSync,
      onStreamEvent,
      readyAttachments,
      clearAttachments,
      ws,
      autoTitleSession,
      accessTokenRef,
      activeSessionIdRef,
    ],
  );
  handleSendRef.current = (text: string) => void handleSend(text);

  // ── Mention picker ──
  // 画布上的选中元素：让用户能 @「刚才那块」，agent 拿 id 去 inspect/manipulate。
  const canvasElementMentionItems: MessageMentionPickerItem[] = (
    selectedCanvasElements ?? []
  ).map((element) => ({
    kind: "canvas-element" as const,
    id: element.id,
    label:
      element.type === "text" && element.text?.trim()
        ? element.text.trim().slice(0, 28)
        : element.type === "image"
          ? "画布图片"
          : `画布${element.type}`,
    elementType: element.type,
  }));

  const mentionPickerItems: MessageMentionPickerItem[] = [
    ...canvasElementMentionItems,
    ...(onRequestCanvasImages ? onRequestCanvasImages() : []),
    ...brandKitMentionItems,
    ...imageModelMentionItems,
    ...skillMentionItems,
  ];

  const handleMentionSelect = useCallback(
    (item: MessageMentionPickerItem) => {
      if (item.kind === "canvas-image") {
        addCanvasRef({
          assetId: item.assetId,
          url: item.url,
          mimeType: item.mimeType,
          name: item.name,
        });
        return;
      }

      // 画布元素：直接成为一条 mention（同一个元素重复 @ 只留一条）。
      if (item.kind === "canvas-element") {
        setMessageMentions((prev) =>
          prev.some(
            (m) => m.mentionType === "canvas-element" && m.id === item.id,
          )
            ? prev
            : [
                ...prev,
                {
                  mentionType: "canvas-element" as const,
                  id: item.id,
                  label: item.label,
                  elementType: item.elementType,
                },
              ],
        );
        return;
      }

      setMessageMentions((prev) => {
        let nextMention: MessageMention;
        if (item.kind === "image-model") {
          nextMention = {
            mentionType: "image-model",
            id: item.id,
            label: item.label,
          };
        } else if (item.kind === "skill") {
          nextMention = {
            mentionType: "skill",
            id: item.id,
            label: item.label,
            slug: item.slug,
          };
        } else {
          nextMention = {
            mentionType: "brand-kit-asset",
            id: item.id,
            label: item.label,
            assetType: item.assetType,
            ...(item.textContent !== undefined
              ? { textContent: item.textContent }
              : {}),
            ...(item.fileUrl !== undefined ? { fileUrl: item.fileUrl } : {}),
          };
        }

        if (
          prev.some(
            (m) =>
              m.mentionType === nextMention.mentionType &&
              m.id === nextMention.id,
          )
        ) {
          return prev;
        }
        return [...prev, nextMention];
      });
    },
    [addCanvasRef],
  );

  // Picking a skill from the empty-state grid is the same act as picking it from the
  // @ menu: it attaches a mention the agent resolves to /workspace-skills/<slug>.
  const handlePickSkill = useCallback(
    (skill: SkillMentionItem) => {
      handleMentionSelect(skill);
    },
    [handleMentionSelect],
  );

  const handleDistillSkill = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) {
      showToast("先在画布里对话两轮，再存为技能");
      return;
    }
    setDistillBusy(true);
    try {
      const { draft } = await distillSkillFromSession(
        accessTokenRef.current,
        sessionId,
      );
      setSkillMenuOpen(false);
      setDistillDraft(draft);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "沉淀失败，稍后再试");
    } finally {
      setDistillBusy(false);
    }
  }, [showToast]);

  const handleSaveDistilledSkill = useCallback(
    async (data: {
      name: string;
      description: string;
      category:
        | "brand"
        | "delivery"
        | "image"
        | "ui"
        | "tool"
        | "custom";
      skillContent: string;
    }) => {
      const created = await createSkill(accessTokenRef.current, data);
      await installSkill(accessTokenRef.current, created.skill.id);
      await reloadWorkspaceSkills();
      setDistillDraft(null);
      showToast("技能已保存并装入工作区");
    },
    [reloadWorkspaceSkills, showToast],
  );

  const handleRemoveMention = useCallback((mention: MessageMention) => {
    setMessageMentions((prev) =>
      prev.filter(
        (item) =>
          !(item.mentionType === mention.mentionType && item.id === mention.id),
      ),
    );
  }, []);

  // ── Auto-send initial prompt ──
  useEffect(() => {
    if (
      !initialPrompt ||
      sessionsLoading ||
      !ws.connected ||
      initialPromptSent.current
    )
      return;

    let storedAttachments: ReadyAttachment[] | undefined;
    let storedImageGenerationPreference: ImageGenerationPreference | undefined;
    let storedAgentModel: string | undefined;
    try {
      const raw = sessionStorage.getItem(INITIAL_ATTACHMENTS_KEY);
      if (raw) {
        storedAttachments = JSON.parse(raw) as ReadyAttachment[];
        sessionStorage.removeItem(INITIAL_ATTACHMENTS_KEY);
      }

      const preferenceRaw = sessionStorage.getItem(
        INITIAL_IMAGE_GENERATION_PREFERENCE_KEY,
      );
      if (preferenceRaw) {
        storedImageGenerationPreference = JSON.parse(
          preferenceRaw,
        ) as ImageGenerationPreference;
        sessionStorage.removeItem(INITIAL_IMAGE_GENERATION_PREFERENCE_KEY);
      }

      const modelRaw = sessionStorage.getItem(INITIAL_AGENT_MODEL_KEY);
      if (modelRaw) {
        storedAgentModel = modelRaw;
        sessionStorage.removeItem(INITIAL_AGENT_MODEL_KEY);
      }
    } catch {
      // Malformed JSON or unavailable storage
    }

    if (storedAgentModel) {
      agentModelRef.current = storedAgentModel;
    }

    const timer = setTimeout(() => {
      if (!activeSessionIdRef.current) return;
      initialPromptSent.current = true;
      void handleSend(
        initialPrompt,
        storedAttachments,
        storedImageGenerationPreference,
      );
    }, 0);

    return () => clearTimeout(timer);
  }, [
    initialPrompt,
    sessionsLoading,
    ws.connected,
    handleSend,
    activeSessionIdRef,
  ]);

  // ── Reconnection: resume canvas binding + reload messages ──
  // Uses the shared applyStreamEvent to handle live events — no duplicated logic.
  useEffect(() => {
    if (!ws.connected || sessionsLoading) {
      if (!ws.connected) prevConnectedRef.current = false;
      return;
    }
    if (prevConnectedRef.current) return;
    prevConnectedRef.current = true;

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;

    // Skip if initialPrompt effect will handle binding
    if (initialPrompt && !initialPromptSent.current) return;

    void (async () => {
      // Reload messages from DB (server may have persisted while disconnected)
      await reloadMessages(sessionId);

      // Resume canvas binding (after DB messages are set)
      ws.resumeCanvas(canvasId, (ack) => {
        const activeRunId = (ack.payload as Record<string, unknown>)
          .activeRunId;
        if (activeRunId && typeof activeRunId === "string") {
          setStreaming(true);

          const assistantId = `resumed_${activeRunId}`;
          // Must use updateSessionMessages (not setMessages) so the placeholder
          // lands in msgCacheRef as well as React state. applyStreamEvent reads
          // from the cache — if the placeholder only lives in React state, stream
          // events can't find it and the first updateSessionMessages call
          // overwrites state back to the stale cache (losing the placeholder).
          updateSessionMessages(sessionId, (prev) => {
            if (prev.some((m) => m.id === assistantId)) return prev;
            return [
              ...prev,
              {
                id: assistantId,
                role: "assistant" as const,
                contentBlocks: [],
              },
            ];
          });

          // Reuse the shared stream event handler — eliminates ~70 lines of duplication
          const unsub = ws.onEvent((evt) => {
            if (evt.runId !== activeRunId) return;

            applyStreamEvent(evt, assistantId, sessionId);
            onStreamEvent?.(evt);

            // Fire canvas insertion callbacks for artifacts arriving after reconnect.
            // Skip if the backend already inserted the element (elementId in output).
            const wsBackendInserted =
              evt.type === "tool.completed" &&
              evt.output &&
              typeof (evt.output as Record<string, unknown>).elementId ===
                "string";
            if (
              evt.type === "tool.completed" &&
              evt.artifacts &&
              evt.toolName !== "screenshot_canvas" &&
              !wsBackendInserted
            ) {
              for (const artifact of evt.artifacts) {
                if (artifact.type === "image" && onImageGenerated) {
                  onImageGenerated(artifact as ImageArtifact);
                }
                if (artifact.type === "video" && onVideoGenerated) {
                  onVideoGenerated(artifact as VideoArtifact);
                }
              }
            }

            if (evt.type === "canvas.sync" && onCanvasSync) {
              onCanvasSync();
            }

            if (
              evt.type === "run.completed" ||
              evt.type === "run.failed" ||
              evt.type === "run.canceled"
            ) {
              setStreaming(false);
              unsub();
            }
          });
        }
      });
    })();
  }, [
    ws.connected,
    ws,
    canvasId,
    sessionsLoading,
    applyStreamEvent,
    onStreamEvent,
    onImageGenerated,
    onVideoGenerated,
    onCanvasSync,
    activeSessionIdRef,
    reloadMessages,
    updateSessionMessages,
    setStreaming,
    initialPrompt,
  ]);

  // ── Collapsed state ──
  if (!open) {
    return (
      <div className="absolute right-3 top-3 z-20">
        <button
          onClick={onToggle}
          type="button"
          className="group inline-flex items-center gap-1 rounded-xl bg-card/80 backdrop-blur-sm border border-border px-2.5 py-1.5 text-xs text-foreground/60 shadow-sm hover:bg-card hover:text-foreground transition-colors cursor-pointer md:px-2.5 md:py-1.5 min-h-[36px] md:min-h-0"
        >
          <svg
            aria-hidden="true"
            className="size-4 md:size-3.5"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              fill="currentColor"
              fillOpacity={0.9}
              d="M18.25 3c2.071 0 3.946 2.16 3.946 4.23L22 15.75a3.75 3.75 0 0 1-3.75 3.75h-2.874a.25.25 0 0 0-.16.058l-2.098 1.738a1.75 1.75 0 0 1-2.24-.007l-2.065-1.73a.25.25 0 0 0-.162-.059H5.75A3.75 3.75 0 0 1 2 15.75v-9A3.75 3.75 0 0 1 5.75 3zM7.5 10q-.053 0-.104.005a1.25 1.25 0 0 0-1.14 1.117l-.006.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 7.5 10m4.5 0q-.053 0-.104.005a1.25 1.25 0 0 0-1.14 1.117l-.006.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 12 10m4.5 0q-.053 0-.105.005a1.25 1.25 0 0 0-1.138 1.117l-.007.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 16.5 10"
            />
          </svg>
          {t("对话")}
        </button>
      </div>
    );
  }

  // Shared event isolation — prevent keyboard/clipboard events from bleeding
  // into Excalidraw canvas when the sidebar has focus.
  const eventIsolationProps = {
    onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
    onKeyUp: (e: React.KeyboardEvent) => e.stopPropagation(),
    onCopy: (e: React.ClipboardEvent) => e.stopPropagation(),
    onCut: (e: React.ClipboardEvent) => e.stopPropagation(),
    onPaste: (e: React.ClipboardEvent) => e.stopPropagation(),
    onWheel: (e: React.WheelEvent) => e.stopPropagation(),
  };

  // The inner panel content is shared across all breakpoints.
  // Extracted as a variable to avoid duplicating the chat UI tree
  // between overlay (mobile/tablet) and inline (desktop) render paths.
  const panelContent = (
    <>
      {/* Header */}
      <div className="flex min-h-[48px] items-center justify-between pl-4 pr-2">
        <div className="flex items-center gap-1 min-w-0">
          <h2 className="text-sm font-semibold text-foreground shrink-0">
            Look Agent
          </h2>
          {!sessionsLoading && (
            <SessionSelector
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelect={handleSelectSession}
              onNewChat={handleNewChat}
              onDelete={handleDeleteSession}
            />
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
          title="Collapse panel"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              d="M4 3.25a.75.75 0 0 1 .75.75v16a.75.75 0 0 1-1.5 0V4A.75.75 0 0 1 4 3.25m9.47 2.22a.75.75 0 0 1 1.06 0l6 6a.75.75 0 0 1 0 1.06l-6 6a.75.75 0 1 1-1.06-1.06l4.72-4.72H8a.75.75 0 0 1 0-1.5h10.19l-4.72-4.72a.75.75 0 0 1 0-1.06"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>

      {/* Disconnected banner */}
      {!ws.connected && (
        <div className="flex items-center gap-2 px-4 py-2 bg-muted border-b border-border">
          <div className="h-2 w-2 rounded-full bg-red-500 animate-[pulse_1.2s_ease-in-out_infinite]" />
          <span className="text-xs text-muted-foreground">
            {t("连接已断开，正在重连...")}
          </span>
        </div>
      )}

      {/* Messages */}
      <ErrorBoundary
        onError={(err) =>
          console.error("[chat-sidebar] message area render crashed:", err)
        }
      >
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col gap-6 px-4 py-4"
          aria-live="polite"
          aria-relevant="additions"
        >
          {sessionsLoading || messagesLoading ? (
            <div className="flex h-full items-center justify-center">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
            </div>
          ) : messages.length === 0 ? (
            <ChatSkills
              onSend={handleSend}
              skills={skillMentionItems}
              onPickSkill={handlePickSkill}
              activeSkillSlugs={messageMentions.flatMap((m) =>
                m.mentionType === "skill" ? [m.slug] : [],
              )}
            />
          ) : (
            messages.map((msg, msgIndex) => (
              <ChatMessage
                key={msg.id}
                role={msg.role}
                canvasId={canvasId}
                onSend={(text) => void handleSend(text)}
                {...(msg.role === "assistant" &&
                msgIndex === messages.length - 1 &&
                !streaming
                  ? {
                      onRetry: () => {
                        // 找到这条回答对应的那条用户消息，原文重发。
                        // 不用"最新一条用户消息"，是为了历史会话里点旧回答的重试也指向正确的问题。
                        const previousUser = messages
                          .slice(0, msgIndex)
                          .reverse()
                          .find((m) => m.role === "user");
                        const text = (previousUser?.contentBlocks ?? [])
                          .filter((b) => b.type === "text")
                          .map((b) => (b.type === "text" ? b.text : ""))
                          .join("\n")
                          .trim();
                        if (text) void handleSend(text);
                      },
                    }
                  : {})}
                contentBlocks={msg.contentBlocks}
                isStreaming={
                  streaming &&
                  msg.role === "assistant" &&
                  msg === messages[messages.length - 1]
                }
              />
            ))
          )}
          <div ref={messagesEndRef} />
        </div>
      </ErrorBoundary>

      {/* Input */}
      <div className="relative">
        {atQuery !== null && mentionPickerItems.length > 0 && (
          <MessageMentionPicker
            items={mentionPickerItems}
            query={atQuery}
            onSelect={(item) => {
              handleMentionSelect(item);
              chatInputRef.current?.clearAtQuery();
              setAtQuery(null);
            }}
            onClose={() => setAtQuery(null)}
          />
        )}
        <div className="flex items-center gap-2 px-3 pt-2">
          <button
            type="button"
            onClick={() => setSkillMenuOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              skillMenuOpen
                ? "border-foreground/30 bg-muted text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            <svg
              aria-hidden="true"
              className="h-3 w-3"
              viewBox="0 0 24 24"
              fill="none"
            >
              <path
                d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
              />
            </svg>
            {t("技能")}
          </button>
          {messageMentions.some((m) => m.mentionType === "skill") && (
            <span className="text-xs text-muted-foreground">
              已附加{" "}
              {messageMentions.filter((m) => m.mentionType === "skill").length}{" "}
              个
            </span>
          )}
        </div>

        {skillMenuOpen && skillMentionItems.length > 0 && (
          <div className="absolute bottom-full left-3 right-3 z-20 mb-2 max-h-[260px] overflow-y-auto rounded-xl border border-border bg-card p-2 shadow-lg">
            <div className="grid grid-cols-2 gap-1.5">
              {sortSkills(skillMentionItems).map((skill) => {
                const meta = describeSkill(skill.slug);
                const active = messageMentions.some(
                  (m) => m.mentionType === "skill" && m.id === skill.id,
                );
                return (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => {
                      handlePickSkill(skill);
                      setSkillMenuOpen(false);
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                      active
                        ? "border-foreground/30 bg-muted"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <span className="block text-xs font-semibold text-foreground">
                      {meta.label}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {meta.hint}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleDistillSkill}
              disabled={distillBusy}
              className="mt-1.5 w-full rounded-lg border border-dashed border-border px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-60"
            >
              {distillBusy ? "正在沉淀这段对话…" : "把这段对话存为技能"}
            </button>
          </div>
        )}

        <ChatInput
          ref={chatInputRef}
          onSend={handleSend}
          disabled={streaming || sessionsLoading}
          isResponding={streaming}
          onStop={() => {
            if (currentRunIdRef.current) {
              ws.cancelRun(currentRunIdRef.current);
            }
            setStreaming(false);
          }}
          attachments={imageAttachments}
          onAddFiles={addFiles}
          onRemoveAttachment={removeAttachment}
          onRetryAttachment={retryUpload}
          isUploading={isUploading}
          onAtQuery={setAtQuery}
          mentions={messageMentions}
          onRemoveMention={handleRemoveMention}
          {...(selectedCanvasElements ? { selectedCanvasElements } : {})}
        />
      </div>

      <CreateSkillDialog
        open={distillDraft !== null}
        onOpenChange={(next) => {
          if (!next) setDistillDraft(null);
        }}
        initialValues={distillDraft}
        onSubmit={handleSaveDistilledSkill}
      />
    </>
  );

  const creditDialogEl = creditDialog && (
    <CreditInsufficientDialog
      open={creditDialog.open}
      onClose={() => setCreditDialog(null)}
      currentBalance={creditDialog.currentBalance}
      requiredAmount={creditDialog.requiredAmount}
      plan={creditDialog.plan}
      dailyClaimed={creditDialog.dailyClaimed}
      onClaimDaily={async () => {
        await claimDailyCredits(accessTokenRef.current);
      }}
    />
  );

  // ── Mobile / Tablet: full-screen overlay with backdrop ──
  if (isOverlay) {
    return (
      <>
        {/* Semi-transparent backdrop — click to close */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop is a non-interactive dismissal layer, keyboard close is handled via Escape */}
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-200"
          onClick={onToggle}
        />
        {/* Chat panel — full screen on mobile, fixed-width drawer on tablet */}
        <div
          className={
            breakpoint === "mobile"
              ? "fixed inset-0 z-50 flex flex-col bg-card animate-in slide-in-from-right duration-250"
              : "fixed inset-y-0 right-0 z-50 flex w-[min(372px,100vw)] flex-col border-l border-border bg-card shadow-2xl animate-in slide-in-from-right duration-250"
          }
          {...eventIsolationProps}
        >
          {panelContent}
        </div>
        {creditDialogEl}
      </>
    );
  }

  // ── Desktop: inline side-by-side with resize handle ──
  return (
    <div
      className="flex h-full shrink-0"
      style={{ width: sidebarWidth }}
      {...eventIsolationProps}
    >
      {/* Resize handle -- supports mouse, touch, and keyboard (ArrowLeft/ArrowRight) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize chat panel"
        aria-valuenow={sidebarWidth}
        aria-valuemin={SIDEBAR_MIN}
        aria-valuemax={SIDEBAR_MAX}
        tabIndex={0}
        className="w-2 shrink-0 cursor-col-resize bg-gradient-to-r from-transparent via-border to-transparent shadow-[1px_0_10px_rgba(15,23,42,0.06)] transition-all hover:via-muted-foreground/40 hover:shadow-[1px_0_14px_rgba(15,23,42,0.1)] active:via-muted-foreground/60 active:shadow-[1px_0_16px_rgba(15,23,42,0.14)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        onKeyDown={handleResizeKeyDown}
      />
      <div className="flex flex-1 flex-col bg-card min-w-0">{panelContent}</div>
      {creditDialogEl}
    </div>
  );
}
