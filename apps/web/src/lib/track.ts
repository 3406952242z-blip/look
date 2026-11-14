"use client";

/**
 * @analytics — 极简前端埋点。
 *
 * 约束：
 * - 绝不阻塞或影响主流程：所有网络错误吞掉。
 * - 批量 5 条或 5 秒 flush，页面隐藏时用 sendBeacon 兜底。
 * - session_key 存 sessionStorage，用来把「一次体验」串起来（首访 → 首次出图 → 导出）。
 */

export type TrackProps = Record<string, string | number | boolean | null>;

type QueuedEvent = {
  name: string;
  // exactOptionalPropertyTypes: true → 可选字段必须显式允许 undefined
  props?: TrackProps | undefined;
  path?: string | undefined;
  sessionKey?: string | undefined;
};

const ENDPOINT = "/api/events";
const MAX_BATCH = 5;
const FLUSH_MS = 5000;
const SESSION_KEY = "look:session-key";

let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function getSessionKey(): string | undefined {
  try {
    let key = sessionStorage.getItem(SESSION_KEY);
    if (!key) {
      key =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(SESSION_KEY, key);
    }
    return key;
  } catch {
    return undefined;
  }
}

/** 从 Supabase 的 localStorage 条目里取 access_token（不在任何组件里也能记到人）。 */
function getAccessToken(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        return (JSON.parse(raw)?.access_token as string) ?? null;
      }
    }
  } catch {
    /* 取不到就当匿名 */
  }
  return null;
}

function send(events: QueuedEvent[]): void {
  if (events.length === 0) return;
  const token = getAccessToken();
  const body = JSON.stringify({ events });
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    // 页面即将卸载时 fetch 会被掐断，sendBeacon 更可靠。
    if (typeof navigator !== "undefined" && navigator.sendBeacon && !token) {
      navigator.sendBeacon(
        ENDPOINT,
        new Blob([body], { type: "application/json" }),
      );
      return;
    }
    void fetch(ENDPOINT, {
      method: "POST",
      headers,
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* 埋点永不报错 */
  }
}

function flush(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const batch = queue;
  queue = [];
  send(batch);
}

function scheduleFlush(): void {
  if (timer) return;
  timer = setTimeout(flush, FLUSH_MS);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

/** 记一个事件。name 用 snake_case，props 只放可枚举的标量。 */
export function track(name: string, props?: TrackProps): void {
  if (typeof window === "undefined") return;
  try {
    queue.push({
      name,
      props,
      path: window.location.pathname,
      sessionKey: getSessionKey(),
    });
    if (queue.length >= MAX_BATCH) flush();
    else scheduleFlush();
  } catch {
    /* 埋点永不报错 */
  }
}

/** 已知的漏斗事件名（写死避免各处拼错）。 */
export const EVENT = {
  signupCompleted: "signup_completed",
  projectCreated: "project_created",
  generationSucceeded: "generation_succeeded",
  generationFailed: "generation_failed",
  exportCompleted: "export_completed",
  shareCreated: "share_created",
  templateUsed: "template_used",
} as const;
