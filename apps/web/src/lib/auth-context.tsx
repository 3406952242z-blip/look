"use client";

import type { Session, User } from "@supabase/supabase-js";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { getSupabaseBrowserClient } from "./supabase-browser";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();

    // getSession() can hang instead of rejecting: it takes the refresh lock and,
    // if another tab holds it or the refresh request never settles, the promise
    // simply never resolves. Nothing used to clear `loading` in that case, so
    // every route gated on authLoading sat on the loading screen forever. It also
    // had no catch, so a rejection bricked the app the same way.
    let settled = false;
    const finish = (next: Session | null) => {
      if (settled) return;
      settled = true;
      setSession(next);
      setUser(next?.user ?? null);
      setLoading(false);
    };

    const authTimeout = setTimeout(() => {
      if (settled) return;
      finish(null);
    }, 10_000);

    supabase.auth
      .getSession()
      .then(({ data }) => {
        clearTimeout(authTimeout);
        finish(data.session);
      })
      .catch(() => {
        clearTimeout(authTimeout);
        finish(null);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      clearTimeout(authTimeout);
      finish(newSession);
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
  }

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
