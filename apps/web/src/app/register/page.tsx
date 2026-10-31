"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useLocale } from "@/lib/i18n";
import { AuthShell } from "../../components/auth/auth-shell";
import { LoadingScreen } from "../../components/loading-screen";
import { RegisterForm } from "../../components/register-form";
import { useAuth } from "../../lib/auth-context";

export default function RegisterPage() {
  const { t } = useLocale();
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.replace("/home");
    }
  }, [user, loading, router]);

  if (loading || user) return <LoadingScreen />;

  return (
    <AuthShell
      title={t("创建账号")}
      description={t("邮箱+密码注册，任何设备回来都能接着创作。")}
      features={[
        "独立账号，随时随地登录",
        "画布、项目、品牌套件云端同步",
        "新用户每日积分自动到账",
      ]}
    >
      <RegisterForm />
    </AuthShell>
  );
}
