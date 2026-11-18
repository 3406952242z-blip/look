"use client";

/**
 * MyApiSection — BYO API：自带模型服务商。
 * 顶部一句协议说明；下面按用途分组卡片（Agent / 图片 / 视频 / 建模 / 音频），
 * 每张卡片直观填写：API 地址 + Key + 模型名。key 只写不读（保存后不回传）。
 */

import {
  Box,
  Film,
  PlugZap,
  ImageIcon,
  KeyRound,
  Loader2,
  Music,
  Save,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";

import { useLocale } from "@/lib/i18n";
import {
  fetchUserApiConfig,
  saveUserApiConfig,
  testUserApiConnection,
} from "@/lib/server-api";
import { cn } from "@/lib/utils";

interface MyApiSectionProps {
  accessToken: string;
}

export function MyApiSection({ accessToken }: MyApiSectionProps) {
  const { t, locale } = useLocale();
  const zh = locale === "zh";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [imageBaseUrl, setImageBaseUrl] = useState("");
  const [imageApiKey, setImageApiKey] = useState("");
  const [imageModel, setImageModel] = useState("");
  const [imageConfigured, setImageConfigured] = useState(false);

  const [agentBaseUrl, setAgentBaseUrl] = useState("");
  const [agentApiKey, setAgentApiKey] = useState("");
  const [agentModel, setAgentModel] = useState("");
  const [agentConfigured, setAgentConfigured] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchUserApiConfig(accessToken)
      .then((cfg) => {
        if (cancelled) return;
        setImageBaseUrl(cfg.imageBaseUrl);
        setImageModel(cfg.imageModel);
        setImageConfigured(cfg.imageConfigured);
        setAgentBaseUrl(cfg.agentBaseUrl);
        setAgentModel(cfg.agentModel);
        setAgentConfigured(Boolean(cfg.agentBaseUrl || cfg.agentModel));
      })
      .catch(() => {
        if (!cancelled) setError(zh ? "加载失败" : "Failed to load");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, zh]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const payload: Record<string, string> = {
        imageBaseUrl: imageBaseUrl.trim(),
        imageModel: imageModel.trim(),
        agentBaseUrl: agentBaseUrl.trim(),
        agentModel: agentModel.trim(),
      };
      // empty key input = keep existing server-side
      if (imageApiKey.trim()) payload.imageApiKey = imageApiKey.trim();
      if (agentApiKey.trim()) payload.agentApiKey = agentApiKey.trim();
      await saveUserApiConfig(accessToken, payload);
      if (imageApiKey.trim()) setImageConfigured(true);
      if (agentApiKey.trim()) setAgentConfigured(true);
      setImageApiKey("");
      setAgentApiKey("");
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(zh ? "保存失败" : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleClearImageKey = async () => {
    setSaving(true);
    try {
      await saveUserApiConfig(accessToken, { imageApiKey: "clear" });
      setImageConfigured(false);
    } catch (e) {
      setError(zh ? "清除失败" : "Clear failed");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testUserApiConnection(accessToken, {
        kind: "image",
        ...(imageBaseUrl.trim() ? { baseUrl: imageBaseUrl.trim() } : {}),
        ...(imageApiKey.trim() ? { apiKey: imageApiKey.trim() } : {}),
      });
      setTestResult({ ok: result.ok, message: result.message });
    } catch {
      setTestResult({ ok: false, message: zh ? "测试请求失败" : "Test failed" });
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="text-sm text-muted-foreground">
        {zh ? "加载中…" : "Loading…"}
      </div>
    );
  }

  return (
    <section className="mb-8 rounded-xl border bg-card p-4">
      <div className="mb-1 flex items-center gap-2">
        <KeyRound className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{t("自带 API")}</h2>
      </div>
      <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
        {zh
          ? "任意 OpenAI 兼容服务商都能接：官方、中转站、自建网关、本地 Ollama/vLLM 都行 —— 只要它实现了 Chat Completions / Images 协议。填进去之后对应能力走你的 key，不消耗平台积分；留空就用平台默认。"
          : "OpenAI-compatible protocol (Chat Completions / Images). Your own keys power the matching capability and never consume platform credits; leave blank to use the platform default."}
      </p>

      <div className="grid gap-3">
        <ApiCard
          icon={<Sparkles className="size-4" />}
          title={zh ? "Agent 大脑" : "Agent brain"}
          hint={
            zh
              ? "对话与创作主模型（OpenAI 兼容 Chat Completions）"
              : "Chat & creation model (OpenAI-compatible chat completions)"
          }
          configured={agentConfigured}
          fields={[
            {
              label: zh ? "API 地址" : "Base URL",
              value: agentBaseUrl,
              onChange: setAgentBaseUrl,
              placeholder: "https://api.openai.com/v1",
            },
            {
              label: "API Key",
              value: agentApiKey,
              onChange: setAgentApiKey,
              placeholder: agentConfigured
                ? zh
                  ? "已配置（输入新值可覆盖）"
                  : "Configured (type to overwrite)"
                : "sk-...",
              type: "password",
            },
            {
              label: zh ? "模型名" : "Model",
              value: agentModel,
              onChange: setAgentModel,
              placeholder: "gpt-4o / qwen3.8-max",
            },
          ]}
        />
        <ApiCard
          icon={<ImageIcon className="size-4" />}
          title={zh ? "图片生成" : "Image generation"}
          hint={
            zh
              ? "文生图 / 图编辑（OpenAI Images 兼容）"
              : "Text-to-image / image edit (OpenAI Images compatible)"
          }
          configured={imageConfigured}
          onClear={imageConfigured ? handleClearImageKey : undefined}
          clearLabel={zh ? "清除 Key" : "Clear key"}
          fields={[
            {
              label: zh ? "API 地址" : "Base URL",
              value: imageBaseUrl,
              onChange: setImageBaseUrl,
              placeholder: "https://api.openai.com/v1",
            },
            {
              label: "API Key",
              value: imageApiKey,
              onChange: setImageApiKey,
              placeholder: imageConfigured
                ? zh
                  ? "已配置（输入新值可覆盖）"
                  : "Configured (type to overwrite)"
                : "sk-...",
              type: "password",
            },
            {
              label: zh ? "模型名" : "Model",
              value: imageModel,
              onChange: setImageModel,
              placeholder: "gpt-image-2",
            },
          ]}
        />
        <ComingSoonCard
          icon={<Film className="size-4" />}
          title={zh ? "视频生成" : "Video"}
          desc={
            zh
              ? "接入 Sora / Veo / 可灵等视频模型，即将开放"
              : "Sora / Veo / Kling video models — coming soon"
          }
        />
        <ComingSoonCard
          icon={<Box className="size-4" />}
          title={zh ? "3D 建模" : "3D modeling"}
          desc={
            zh
              ? "文本 / 图片生成 3D 资产，即将开放"
              : "Text/image to 3D assets — coming soon"
          }
        />
        <ComingSoonCard
          icon={<Music className="size-4" />}
          title={zh ? "音频生成" : "Audio"}
          desc={
            zh
              ? "语音合成与音乐生成，即将开放"
              : "TTS & music generation — coming soon"
          }
        />
      </div>

      {error && <p className="mt-3 text-xs text-destructive">{error}</p>}

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {zh ? "保存配置" : "Save"}
        </button>
        <button
          type="button"
          onClick={handleTest}
          disabled={testing || loading}
          className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          {testing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <PlugZap className="size-4" />
          )}
          {zh ? "测试连接" : "Test"}
        </button>
        {saved && (
          <span className="text-xs text-green-600">
            {zh ? "已保存" : "Saved"}
          </span>
        )}
        {testResult && (
          <span
            className={
              testResult.ok
                ? "text-xs text-green-600"
                : "text-xs text-amber-600"
            }
          >
            {testResult.message}
          </span>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function ApiCard({
  icon,
  title,
  hint,
  configured,
  fields,
  onClear,
  clearLabel,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  configured: boolean;
  fields: Array<{
    label: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    type?: string;
  }>;
  onClear?: (() => void) | undefined;
  clearLabel?: string | undefined;
}) {
  return (
    <div className="rounded-lg border bg-background/40 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-sm font-medium">{title}</span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-medium",
            configured
              ? "bg-green-500/10 text-green-600"
              : "bg-muted text-muted-foreground",
          )}
        >
          {configured ? "✓" : "—"}
        </span>
        {onClear && clearLabel && (
          <button
            type="button"
            onClick={onClear}
            className="ml-auto h-7 rounded-md border px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {clearLabel}
          </button>
        )}
      </div>
      <p className="mb-2.5 text-[11px] text-muted-foreground">{hint}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {fields.map((f) => (
          <Field key={f.label} {...f} />
        ))}
      </div>
    </div>
  );
}

function ComingSoonCard({
  icon,
  title,
  desc,
}: { icon: React.ReactNode; title: string; desc: string }) {
  const { t } = useLocale();
  return (
    <div className="rounded-lg border border-dashed bg-background/20 p-3 opacity-60">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-sm font-medium text-muted-foreground">
          {title}
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
          {t("即将支持")}
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground">{desc}</p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground/50 focus:ring-1 focus:ring-ring"
      />
    </label>
  );
}
