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
  createUserApiEndpoint,
  deleteUserApiEndpoint,
  fetchUserApiConfig,
  listUserApiEndpoints,
  saveUserApiConfig,
  testUserApiConnection,
  testUserApiEndpoint,
  type UserApiEndpoint,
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
          ? "任意 OpenAI 兼容服务商都能接：官方、第三方网关、自建服务、本地 Ollama/vLLM 都行 —— 只要它实现了 Chat Completions / Images 协议。填进去之后对应能力走你的 key，不消耗平台积分；留空就用平台默认。"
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
        <ChannelsCard accessToken={accessToken} zh={zh} />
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
// 多渠道：一个用户可存多家服务商，按模型名路由
// ---------------------------------------------------------------------------

function ChannelsCard({
  accessToken,
  zh,
}: {
  accessToken: string;
  zh: boolean;
}) {
  const [items, setItems] = useState<UserApiEndpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState("");
  const [adding, setAdding] = useState(false);
  // 渠道用途 / 鉴权方式 / 调用协议。默认值对齐老行为（图片 + Bearer + OpenAI），
  // 所以升级前配好的渠道行为完全不变。
  const [kind, setKind] = useState<"image" | "video">("image");
  const [authStyle, setAuthStyle] = useState<
    "bearer" | "token" | "key-pair" | "header" | "query"
  >("bearer");
  const [protocol, setProtocol] = useState<
    "openai" | "openai-chat" | "replicate" | "raw"
  >("openai");

  const parseModels = (raw: string) =>
    raw
      .split(/[,，\s]+/)
      .map((m) => m.trim())
      .filter(Boolean);

  const reload = async () => {
    try {
      setItems(await listUserApiEndpoints(accessToken));
    } catch {
      setMessage({ ok: false, text: zh ? "读取渠道失败" : "Load failed" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleAdd = async () => {
    if (!label.trim() || !baseUrl.trim() || !apiKey.trim()) {
      setMessage({
        ok: false,
        text: zh ? "名称、接口地址、key 都要填" : "Name, base URL and key are required",
      });
      return;
    }
    setBusy("add");
    setMessage(null);
    try {
      const created = await createUserApiEndpoint(accessToken, {
        label: label.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        models: parseModels(models),
        kind,
        authStyle,
        protocol,
      });
      if (created) {
        setItems((prev) => [...prev, created]);
        setLabel("");
        setBaseUrl("");
        setApiKey("");
        setModels("");
        setKind("image");
        setAuthStyle("bearer");
        setProtocol("openai");
        setAdding(false);
        setMessage({ ok: true, text: zh ? "渠道已保存" : "Channel saved" });
      }
    } catch {
      setMessage({ ok: false, text: zh ? "保存失败（地址要是完整 URL）" : "Save failed" });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async (item?: UserApiEndpoint) => {
    setBusy(item ? `test-${item.id}` : "test-new");
    setMessage(null);
    try {
      const result = await testUserApiEndpoint(
        accessToken,
        item ? { id: item.id } : { baseUrl: baseUrl.trim(), apiKey: apiKey.trim() },
      );
      setMessage({ ok: result.ok, text: result.message });
    } catch {
      setMessage({ ok: false, text: zh ? "测试请求失败" : "Test failed" });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (item: UserApiEndpoint) => {
    setBusy(`del-${item.id}`);
    try {
      await deleteUserApiEndpoint(accessToken, item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch {
      setMessage({ ok: false, text: zh ? "删除失败" : "Delete failed" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-lg border bg-background/40 p-3">
      <div className="mb-1 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <PlugZap className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">
            {zh ? "多渠道（按模型分流）" : "Multiple channels (routed by model)"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {adding ? (zh ? "收起" : "Close") : zh ? "添加渠道" : "Add channel"}
        </button>
      </div>
      <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
        {zh
          ? "同一个模型名写在哪个渠道里，生成时就打哪个渠道 —— 可以 A 站出 flux、B 站出 gpt-image。没命中的走上面那套默认配置。"
          : "A model listed under a channel is generated through that channel. Unmatched models fall back to the config above."}
      </p>

      {loading ? (
        <div className="text-xs text-muted-foreground">
          {zh ? "读取中…" : "Loading…"}
        </div>
      ) : (
        <div className="grid gap-2">
          {items.length === 0 && (
            <div className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
              {zh ? "还没有额外渠道，全部走平台默认。" : "No extra channels yet."}
            </div>
          )}
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-2"
            >
              <span className="text-sm font-medium">{item.label}</span>
              <span
                className={
                  item.kind === "video"
                    ? "rounded bg-foreground/10 px-1.5 py-0.5 text-[11px] text-foreground/70"
                    : "rounded bg-brand-soft px-1.5 py-0.5 text-[11px] text-foreground/70"
                }
              >
                {item.kind === "video" ? (zh ? "视频" : "Video") : zh ? "图片" : "Image"}
              </span>
              <span className="max-w-[240px] truncate text-xs text-muted-foreground">
                {item.baseUrl}
              </span>
              <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {item.keyMasked}
              </span>
              {item.models.length > 0 ? (
                item.models.slice(0, 3).map((m) => (
                  <span
                    key={m}
                    className="rounded border border-border px-1.5 py-0.5 text-xs text-foreground/70"
                  >
                    {m}
                  </span>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">
                  {zh ? "不参与分流" : "not routed"}
                </span>
              )}
              <span className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTest(item)}
                  disabled={busy !== null}
                  className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  {busy === `test-${item.id}` ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    zh ? "测试" : "Test"
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  disabled={busy !== null}
                  className="text-xs text-destructive/80 hover:text-destructive disabled:opacity-50"
                >
                  {zh ? "删除" : "Delete"}
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      {adding && (
        <div className="mt-3 grid gap-2 rounded-md border bg-card p-3 sm:grid-cols-2">
          <Field
            label={zh ? "名称" : "Name"}
            value={label}
            onChange={setLabel}
            placeholder={zh ? "例如 阿里云百炼" : "e.g. DashScope"}
          />
          <Field
            label={zh ? "API 地址" : "Base URL"}
            value={baseUrl}
            onChange={setBaseUrl}
            placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
          />
          <Field
            label="API Key"
            value={apiKey}
            onChange={setApiKey}
            placeholder="sk-..."
            type="password"
          />
          {/* 用途 + 鉴权 + 协议：决定这个渠道能不能真的被调通。
              OpenAI 兼容站填「Bearer + OpenAI 图像」就行，Replicate 要选
              「Token + Replicate」，Higgsfield 那种是「Key:Secret」。 */}
          <div className="grid gap-1.5">
            <span className="text-xs font-medium text-foreground/70">
              {zh ? "用途" : "Used for"}
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setKind("image")}
                className={
                  kind === "image"
                    ? "h-8 rounded-md bg-brand px-3 text-xs font-medium text-brand-foreground"
                    : "h-8 rounded-md border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
                }
              >
                {zh ? "图片" : "Image"}
              </button>
              <button
                type="button"
                onClick={() => setKind("video")}
                className={
                  kind === "video"
                    ? "h-8 rounded-md bg-brand px-3 text-xs font-medium text-brand-foreground"
                    : "h-8 rounded-md border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
                }
              >
                {zh ? "视频" : "Video"}
              </button>
            </div>
          </div>
          <label className="grid gap-1.5">
            <span className="text-xs font-medium text-foreground/70">
              {zh ? "鉴权方式" : "Auth style"}
            </span>
            <select
              value={authStyle}
              onChange={(e) => setAuthStyle(e.target.value as typeof authStyle)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="bearer">Bearer sk-...（OpenAI 系）</option>
              <option value="token">Token r8_...（Replicate）</option>
              <option value="key-pair">Key id:secret（Higgsfield）</option>
              <option value="header">自定义头 X-Api-Key</option>
              <option value="query">URL 参数 ?api_key=</option>
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="text-xs font-medium text-foreground/70">
              {zh ? "调用协议" : "Protocol"}
            </span>
            <select
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as typeof protocol)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="openai">
                {zh ? "OpenAI 图像（/images/generations）" : "OpenAI images"}
              </option>
              <option value="openai-chat">
                {zh ? "OpenAI Chat（从回复里取图）" : "OpenAI chat"}
              </option>
              <option value="replicate">
                {zh ? "Replicate（异步轮询）" : "Replicate"}
              </option>
              <option value="raw">
                {zh ? "原样 JSON（私有协议）" : "Raw JSON"}
              </option>
            </select>
          </label>
          <Field
            label={zh ? "模型名（逗号分隔，可留空）" : "Models (comma separated)"}
            value={models}
            onChange={setModels}
            placeholder="qwen-image-3.0-pro, flux-1.1-pro"
          />
          <div className="flex items-center gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => void handleAdd()}
              disabled={busy !== null}
              className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy === "add" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {zh ? "保存渠道" : "Save channel"}
            </button>
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={busy !== null || !baseUrl.trim() || !apiKey.trim()}
              className="flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs disabled:opacity-50"
            >
              {busy === "test-new" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <PlugZap className="size-3.5" />
              )}
              {zh ? "测试连接" : "Test"}
            </button>
          </div>
        </div>
      )}

      {message && (
        <p
          className={
            message.ok ? "mt-2 text-xs text-green-600" : "mt-2 text-xs text-amber-600"
          }
        >
          {message.text}
        </p>
      )}
    </div>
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
            "rounded-full px-2 py-0.5 text-xs font-medium",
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
            className="ml-auto h-7 rounded-md border px-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {clearLabel}
          </button>
        )}
      </div>
      <p className="mb-2.5 text-xs text-muted-foreground">{hint}</p>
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
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {t("即将支持")}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{desc}</p>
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
