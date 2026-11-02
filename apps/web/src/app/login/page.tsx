"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

import { AuthShell } from "../../components/auth/auth-shell";
import { LoadingScreen } from "../../components/loading-screen";
import { LoginForm } from "../../components/login-form";
import { useAuth } from "../../lib/auth-context";

const CALLBACK_ERROR_MESSAGES: Record<string, string> = {
  auth_callback_missing_code:
    "The sign-in link is incomplete. Request a new one and try again.",
  auth_exchange_failed:
    "This sign-in link could not be verified. Request a new one and try again.",
  viewer_bootstrap_failed:
    "Your account was verified, but we could not open your workspace. Please try again.",
  auth_callback_timeout: "Sign-in took too long to complete. Please try again.",
};

function LoginPageContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackError = searchParams.get("error");
  const initialErrorMessage = callbackError
    ? (CALLBACK_ERROR_MESSAGES[callbackError] ??
      "Could not complete sign-in. Please try again.")
    : null;

  useEffect(() => {
    if (!loading && user) {
      router.replace("/home");
    }
  }, [user, loading, router]);

  if (loading || user) return <LoadingScreen />;

  return (
    <AuthShell
      title="把一句话，做成能交付的文件。"
      description="画布上生成、拆层、转曲、裁切、导出 —— 客户拿到的是能继续改的结构，不是一张截图。"
      features={[
        "分层 PSD / 转曲 SVG / 提案 PDF，一处导出",
        "画布上直接圈、直接批；意见与定稿留在一张校样上",
        "密码、邮箱登录链接、Google 三种方式都行",
      ]}
    >
      <LoginForm initialErrorMessage={initialErrorMessage} />
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <LoginPageContent />
    </Suspense>
  );
}
