"use client";

import { Modal } from "@/components/ui/modal";

/**
 * BatchGenerateDialog — P1 整套出图
 *
 * 选一个渠道（小红书/淘宝/Instagram/视频号/通用），一次生成该渠道常用
 * 尺寸的一整套素材，逐张落画布排成一行。走同步 /api/agent/generate-image。
 */

import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
  getViewportCenter,
} from "@/lib/canvas-elements";
import { useLocale } from "@/lib/i18n";
import { generateImageDirect } from "@/lib/server-api";

type ChannelPreset = {
  id: string;
  name: string;
  sizes: Array<{ aspect: string; label: string }>;
};

const CHANNELS: ChannelPreset[] = [
  {
    id: "xiaohongshu",
    name: "小红书",
    sizes: [
      { aspect: "3:4", label: "封面 3:4" },
      { aspect: "1:1", label: "方图 1:1" },
    ],
  },
  {
    id: "taobao",
    name: "淘宝",
    sizes: [
      { aspect: "1:1", label: "主图 1:1" },
      { aspect: "3:4", label: "详情 3:4" },
    ],
  },
  {
    id: "instagram",
    name: "Instagram",
    sizes: [
      { aspect: "1:1", label: "Post 1:1" },
      { aspect: "16:9", label: "Landscape 16:9" },
    ],
  },
  {
    id: "shipinhao",
    name: "视频号",
    sizes: [
      { aspect: "9:16", label: "竖版 9:16" },
      { aspect: "16:9", label: "横版 16:9" },
    ],
  },
  {
    id: "generic",
    name: "通用全套",
    sizes: [
      { aspect: "1:1", label: "1:1" },
      { aspect: "3:4", label: "3:4" },
      { aspect: "16:9", label: "16:9" },
    ],
  },
];

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

export function BatchGenerateDialog({
  accessToken,
  excalidrawApi,
  onClose,
}: {
  accessToken: string;
  excalidrawApi: any;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [channelId, setChannelId] = useState("xiaohongshu");
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const channel = CHANNELS.find((c) => c.id === channelId)!;

  const handleRun = useCallback(async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    const center = getViewportCenter(excalidrawApi.getAppState());
    let cursorX = center.x - (channel.sizes.length * 440) / 2;
    try {
      for (let i = 0; i < channel.sizes.length; i++) {
        const size = channel.sizes[i]!;
        setProgress(`生成 ${i + 1}/${channel.sizes.length}（${size.label}）…`);
        const result = await generateImageDirect(accessToken, prompt.trim(), {
          aspectRatio: size.aspect,
          quality: "standard",
          model: "openai-official/gpt-image-2",
        });
        const dataURL = await fetchAsDataURL(result.url);
        const fileId = generateId();
        excalidrawApi.addFiles([
          {
            id: fileId,
            dataURL,
            mimeType: result.mimeType,
            created: Date.now(),
          },
        ]);
        const elW = 380;
        const elH = Math.round(
          elW / (result.height > 0 ? result.width / result.height : 1),
        );
        const element = createExcalidrawImageElement({
          fileId,
          x: cursorX,
          y: center.y - elH / 2,
          width: elW,
          height: elH,
          title: `${channel.name} · ${size.label} · ${prompt.trim().slice(0, 30)}`,
          source: "generated",
          storageUrl: result.url,
        });
        excalidrawApi.updateScene({
          elements: [...excalidrawApi.getSceneElements(), element],
          captureUpdate: "IMMEDIATELY",
        });
        cursorX += elW + 60;
      }
      onClose();
    } catch (e) {
      console.error("[batch-generate] failed:", e);
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }, [prompt, loading, channel, accessToken, excalidrawApi, onClose]);

  return createPortal(
    <Modal open onClose={onClose}>
      <div className="w-[520px] max-w-[95vw] rounded-2xl border-[0.5px] border-border bg-card p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            {t("整套出图")}
          </h3>
          <button
            type="button"
            onClick={() => !loading && onClose()}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            {t("关闭")}
          </button>
        </div>

        <p className="mb-3 text-xs text-muted-foreground">
          {t(
            "选渠道 → 写一次需求 → 自动按该渠道的常用尺寸出齐一套，逐张落在画布上。",
          )}
        </p>

        {/* Channel chips */}
        <div className="mb-3 flex flex-wrap gap-1.5">
          {CHANNELS.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={loading}
              onClick={() => setChannelId(c.id)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                channelId === c.id
                  ? "border-accent bg-accent/10 text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="mb-2 text-[11px] text-muted-foreground">
          将生成：
          {channel.sizes.map((s) => s.label).join(" + ")}（共{" "}
          {channel.sizes.length} 张，标准质量）
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={loading}
          placeholder={t(
            "一次描述整套内容，如：复古汽车主题海报，墨绿与奶油白配色，胶片颗粒质感",
          )}
          className="mb-2 h-20 w-full resize-none rounded-lg border border-border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
        />

        {error && (
          <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {progress ?? ""}
          </span>
          <button
            type="button"
            disabled={!prompt.trim() || loading}
            onClick={() => void handleRun()}
            className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
          >
            {loading ? "生成中…" : "开始出图"}
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
