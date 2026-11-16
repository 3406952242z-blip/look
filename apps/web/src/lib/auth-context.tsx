"use client";

import type { Session, User } from "@supabase/supabase-js";
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { getSupabaseBrowserClient } from "./supabase-browser";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * 全离线桌面安装版没有账号体系：装完即用，不注册、不登录。
 *
 * build-desktop.mjs 在构建时写入 NEXT_PUBLIC_LOOK_LOCAL=1，云端部署（Supabase）
 * 不设这个变量，所以登录/注册流程在网页版完全不变。
 *
 * 注意「自动登录」不等于「伪造会话」：本地网关的 /auth/v1/token 对单用户恒返回
 * 200，但仍然必须真的走一次登录换取 access_token —— 没有 token，所有 RLS 查询
 * 都是 401，画布和项目会全空。
 */
const LOCAL_MODE = process.env.NEXT_PUBLIC_LOOK_LOCAL === "1";
const LOCAL_EMAIL = process.env.NEXT_PUBLIC_LOOK_LOCAL_EMAIL ?? "local@look.local";
const AUTO_LOGIN_OFF_KEY = "look:auto-login-off";

function autoLoginDisabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_LOGIN_OFF_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The session supabase-js persisted, read without taking its refresh lock.
 *
 * getSession() acquires the cross-tab lock "lock:sb-<ref>-auth-token". A tab that
 * froze mid-refresh keeps holding it, and every other tab's getSession() then
 * waits forever — the stored token stays valid meanwhile (the API keeps answering
 * 200), so the app looks stuck on its loading screen with a perfectly good
 * session in hand. Reading storage directly has no lock and no network.
 * Large sessions are stored in chunks: "sb-…-auth-token.0", ".1", …
 */
function readStoredSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const keys = Object.keys(window.localStorage);
    const base = keys.find((k) => /^sb-.*-auth-token$/.test(k));
    let raw: string | null = base ? window.localStorage.getItem(base) : null;
    if (!raw) {
      const chunks = keys
        .filter((k) => /^sb-.*-auth-token\.\d+$/.test(k))
        .sort();
      if (chunks.length === 0) return null;
      raw = chunks.map((k) => window.localStorage.getItem(k) ?? "").join("");
    }
    const parsed = JSON.parse(raw) as Session;
    return parsed?.access_token ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();

    // Nothing gated on auth may depend on a promise that can hang: the fallback
    // below exists so a stalled refresh degrades to "logged out", never to a
    // permanent spinner.
    let settled = false;
    const apply = (next: Session | null) => {
      setSession(next);
      setUser(next?.user ?? null);
      setLoading(false);
    };

    // Optimistic first paint from storage, then let the client correct us.
    const stored = readStoredSession();
    if (stored) {
      settled = true;
      apply(stored);
    }

    const authTimeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      apply(null);
    }, 10_000);

    // 离线安装版：没有已存会话就直接登进去，登录页永远不该出现。
    // 主动点过「退出」的人除外 —— 否则退出后刷新一下又被登回去，像故障。
    if (!stored && LOCAL_MODE && !autoLoginDisabled()) {
      supabase.auth
        .signInWithPassword({ email: LOCAL_EMAIL, password: "local" })
        .then(({ data, error }) => {
          if (error || !data.session) return; // 落到常规路径，最终显示登录表单
          clearTimeout(authTimeout);
          settled = true;
          apply(data.session);
        })
        .catch(() => {});
    }

    // Diagnostics: the loading screen cannot see why it is still up, so the
    // provider reports its boot result to the window for the panel to read.
    (window as unknown as Record<string, unknown>).__authBoot = {
      stored: stored ? "yes" : "no",
      hasUser: stored ? "yes" : "no",
    };

    supabase.auth
      .getSession()
      .then(({ data }) => {
        clearTimeout(authTimeout);
        // A refreshed session carries a new access token and must replace it.
        if (data.session) {
          settled = true;
          apply(data.session);
          return;
        }
        // No session: this is the signed-out case, and it must finish the boot.
        // Clearing the fallback timer without applying null left `loading` true
        // forever for every logged-out visitor — a permanent spinner on /login.
        if (settled) return;
        settled = true;
        apply(null);
      })
      .catch(() => {
        clearTimeout(authTimeout);
        if (settled) return;
        settled = true;
        apply(null);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      clearTimeout(authTimeout);
      settled = true;
      apply(newSession);
    });

    return () => {
      clearTimeout(authTimeout);
      subscription.unsubscribe();
    };
  }, []);

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    // 本地版默认自动登录，主动退出后要停掉自动登录，留一个能退出的出口。
    try {
      window.localStorage.setItem(AUTO_LOGIN_OFF_KEY, "1");
    } catch {}
  }

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    const prev = (w.__authBoot as Record<string, unknown> | undefined) ?? {};
    w.__authBoot = { ...prev, loading, hasUser: user ? "yes" : "no" };
  }, [loading, user]);

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
