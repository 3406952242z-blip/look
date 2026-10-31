"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { useLocale } from "@/lib/i18n";
import { getServerBaseUrl } from "../lib/env";
import { fetchViewer } from "../lib/server-api";
import { getSupabaseBrowserClient } from "../lib/supabase-browser";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Separator } from "./ui/separator";

const stagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
} as any;

const fadeIn = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: "easeOut" } },
} as any;

export function RegisterForm() {
  const { t } = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [codeCountdown, setCodeCountdown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function bootstrapWorkspace(accessToken: string) {
    try {
      await fetchViewer(accessToken);
      // A client-side replace can race the auth provider: the workspace layout
      // runs while the context still reports user=null and bounces straight back
      // to /login, leaving a silent, error-free login loop. The session is
      // already persisted by supabase-js, so a full navigation boots with it.
      window.location.assign("/home");
    } catch {
      setError("Could not finish creating your workspace. Please try again.");
    }
  }

  async function handleSendCode() {
    const trimmed = email.trim();
    if (!trimmed || sendingCode || codeCountdown > 0) return;
    setSendingCode(true);
    setError(null);
    try {
      const res = await fetch(`${getServerBaseUrl()}/api/auth/send-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "发送验证码失败");
        return;
      }
      setCodeCountdown(60);
      const timer = window.setInterval(() => {
        setCodeCountdown((s) => {
          if (s <= 1) window.clearInterval(timer);
          return s - 1;
        });
      }, 1000);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSendingCode(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !password) return;
    if (password !== confirmPassword) {
      setError("两次输入的密码不一致");
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError("请输入邮箱收到的 6 位验证码");
      return;
    }

    setLoading(true);
    setError(null);

    // Self-serve signup through our own endpoint: the service role creates
    // the user with email already confirmed, because Supabase's shared SMTP
    // rarely delivers and the old flow left users stuck on "check your email".
    try {
      const res = await fetch(`${getServerBaseUrl()}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed, password, code: code.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setLoading(false);
        setError(data.error ?? "Registration failed. Please try again.");
        return;
      }
    } catch {
      setLoading(false);
      setError("Network error. Please try again.");
      return;
    }

    // Auto sign-in and enter the workspace immediately.
    const supabase = getSupabaseBrowserClient();
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: trimmed,
      password,
    });

    if (authError) {
      setLoading(false);
      setError(authError.message);
      return;
    }

    const accessToken = data.session?.access_token;
    if (accessToken) {
      await bootstrapWorkspace(accessToken);
      setLoading(false);
      return;
    }

    setLoading(false);
    setSent(true);
  }

  return (
    <div className="w-full max-w-sm">
      <AnimatePresence mode="wait">
        {sent ? (
          <motion.div
            key="sent"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="flex flex-col items-center gap-4 text-center"
          >
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{
                delay: 0.2,
                type: "spring",
                stiffness: 200,
                damping: 15,
              }}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-foreground"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-6 w-6 text-background"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <motion.path
                  d="M5 13l4 4L19 7"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.5, duration: 0.4, ease: "easeOut" }}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </motion.div>
            <h2 className="text-lg font-semibold">Check your email</h2>
            <p className="text-sm text-muted-foreground">
              We sent a confirmation link to <strong>{email}</strong>
            </p>
            <Link
              href="/login"
              className="text-sm text-foreground underline underline-offset-4"
            >
              Back to sign in
            </Link>
          </motion.div>
        ) : (
          <motion.div
            key="form"
            variants={stagger}
            initial="hidden"
            animate="visible"
            exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}
            className="space-y-6"
          >
            <motion.div variants={fadeIn} className="space-y-2 text-center">
              <h2 className="text-2xl font-semibold tracking-tight">
                Create your account
              </h2>
              <p className="text-sm text-muted-foreground">
                Start with email and password
              </p>
            </motion.div>

            <motion.form
              variants={fadeIn}
              onSubmit={handleSubmit}
              className="space-y-4"
            >
              <div className="space-y-2">
                <Label htmlFor="register-email">{t("邮箱")}</Label>
                <Input
                  id="register-email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-password">
                  {t("密码（至少 8 位）")}
                </Label>
                <Input
                  id="register-password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-confirm-password">
                  Confirm password
                </Label>
                <Input
                  id="register-confirm-password"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="code">{t("邮箱验证码")}</Label>
                <div className="flex gap-2">
                  <Input
                    id="code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={t("6 位验证码")}
                    value={code}
                    onChange={(e) =>
                      setCode(e.target.value.replace(/[^0-9]/g, ""))
                    }
                    required
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSendCode}
                    disabled={sendingCode || codeCountdown > 0 || !email.trim()}
                    className="shrink-0"
                  >
                    {codeCountdown > 0
                      ? `${codeCountdown}s`
                      : sendingCode
                        ? "发送中…"
                        : "获取验证码"}
                  </Button>
                </div>
                {codeCountdown > 0 && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    已发送到 {email.trim()}。若 1 分钟内没收到，请检查「垃圾邮件
                    / 被拦截邮件」文件夹，或稍后重新发送。
                  </p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "创建中..." : "创建账号"}
              </Button>
            </motion.form>

            <AnimatePresence>
              {error && (
                <motion.p
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden text-center text-sm text-destructive"
                  role="alert"
                >
                  {error}
                </motion.p>
              )}
            </AnimatePresence>

            <motion.div variants={fadeIn} className="flex items-center gap-4">
              <Separator className="flex-1" />
              <span className="text-xs uppercase text-muted-foreground">
                or
              </span>
              <Separator className="flex-1" />
            </motion.div>

            <motion.p
              variants={fadeIn}
              className="text-center text-sm text-muted-foreground"
            >
              已有账号？{" "}
              <Link
                href="/login"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Sign in
              </Link>
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
