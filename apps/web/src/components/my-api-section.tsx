"use client";

/**
 * MyApiSection — BYO API：每个用户配置自己的模型服务商。
 * key 只写不读（服务端保存后不回传），前端仅显示"已配置"状态。
 */

import { useEffect, useState } from "react";
import { KeyRound, Loader2, Save } from "lucide-react";

import {
  fetchUserApiConfig,
  saveUserApiConfig,
} from "@/lib/server-api";

interface MyApiSectionProps {
  accessToken: string;
}

export function MyApiSection({ accessToken }: MyApiSectionProps) {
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
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await saveUserApiConfig(accessToken, {
        imageBaseUrl: imageBaseUrl.trim(),
        imageModel: imageModel.trim(),
        // empty key input = keep existing; "clear" sentinel wipes it
        ...(imageApiKey.trim() ? { imageApiKey: imageApiKey.trim() } : {}),
        agentBaseUrl: agentBaseUrl.trim(),
        agentModel: agentModel.trim(),
        ...(agentApiKey.trim() ? { agentApiKey: agentApiKey.trim() } : {}),
      });
      setImageConfigured(Boolean(imageApiKey.trim()) || imageConfigured);
      setImageApiKey("");
      setAgentApiKey("");
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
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
      setError(e instanceof Error ? e.message : "清除失败");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-sm text-muted-foreground">加载中…</div>;

  return (
    <section className="mb-8 rounded-xl border bg-card p-4">
      <div className="mb-1 flex items-center gap-2">
        <KeyRound className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">我的 API（自带模型）</h2>
        {imageConfigured && (
          <span className="rounded-full bg-green-500/10 px-2 py-0.5 text-[10px] font-medium text-green-600">
            生图已启用
          </span>
        )}
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        配置你自己的 OpenAI 兼容接口（如 OpenAI / 趣鸭 / 中转站）。配置后生图走你的 key，不消耗平台积分。留空则继续使用平台默认。
      </p>

      <div className="grid gap-3">
        <Field label="生图 API 地址" value={imageBaseUrl} onChange={setImageBaseUrl} placeholder="https://api.openai.com/v1" />
        <Field
          label="生图 API Key"
          value={imageApiKey}
          onChange={setImageApiKey}
          placeholder={imageConfigured ? "已配置（输入新值可覆盖）" : "sk-..."}
          type="password"
        />
        <Field label="生图模型名" value={imageModel} onChange={setImageModel} placeholder="gpt-image-2" />
        <div className="my-1 h-px bg-border" />
        <Field label="Agent API 地址（预留）" value={agentBaseUrl} onChange={setAgentBaseUrl} placeholder="https://api.openai.com/v1" />
        <Field label="Agent API Key（预留）" value={agentApiKey} onChange={setAgentApiKey} placeholder="sk-..." type="password" />
        <Field label="Agent 模型名（预留）" value={agentModel} onChange={setAgentModel} placeholder="gpt-4o" />
      </div>

      {error && (
        <p className="mt-3 text-xs text-destructive">{error}</p>
      )}

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          保存配置
        </button>
        {imageConfigured && (
          <button
            type="button"
            onClick={handleClearImageKey}
            disabled={saving}
            className="h-9 rounded-lg border px-3 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            清除生图 Key
          </button>
        )}
        {saved && <span className="text-xs text-green-600">已保存</span>}
      </div>
    </section>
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
