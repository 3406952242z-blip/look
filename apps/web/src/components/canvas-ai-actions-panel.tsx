"use client";

/**
 * 画布上的「AI 操作」面板 —— 五个一键改图入口。
 *
 * 每个操作走三条路之一，界面上直接标出来，免得用户以为抠图也是「生成」：
 *   edit     调编辑模型重画（改视角、重打光、样机）
 *   canvas   先程序扩画布，再让模型补边（扩图）—— 画幅是算出来的
 *   endpoint 调专用分割模型（抠图），需要用户自己配渠道
 */

import { useCallback, useMemo, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";

import {
  AI_ACTIONS,
  defaultChoice,
  type AiAction,
  type AiActionId,
} from "../lib/ai-actions";
import { MockupStudio } from "./mockup-studio";
import { renderExpandedImage } from "../lib/canvas-expand";
import { insertImageOnCanvas } from "../lib/canvas-elements";
import { generateImageDirect } from "../lib/server-api";

type ExcalidrawApi = {
  getSceneElements: () => readonly any[];
  getAppState: () => any;
  addFiles: (files: any[]) => void;
  updateScene: (scene: { elements: any[]; captureUpdate?: string }) => void;
};

interface Props {
  excalidrawApi: ExcalidrawApi | null;
  accessToken: string;
  onClose: () => void;
}

/** 从选中的元素里翻出图片的可加载地址。只认第一批选中项里的图。 */
function pickSelectedImageSrc(api: ExcalidrawApi): {
  src: string;
  count: number;
} | null {
  const state = api.getAppState();
  const selected = state?.selectedElementIds ?? {};
  const elements = api.getSceneElements();
  // Excalidraw 新版把 files 从 appState 移到了 api.getFiles()：state.files 恒为空对象。
  // 只读 state.files 会让「明明选中了图片」也报「先在画布上选中一张图片」。
  const stateFiles = ((state as unknown as { files?: Record<string, unknown> })
    ?.files ?? {}) as Record<string, any>;
  const apiFiles =
    typeof (api as unknown as { getFiles?: () => Record<string, unknown> })
      .getFiles === "function"
      ? ((api as unknown as { getFiles: () => Record<string, any> }).getFiles())
      : {};
  const files: Record<string, any> = { ...stateFiles, ...apiFiles };
  const picked = elements.filter((el: any) => selected[el.id]);
  const images = picked.filter((el: any) => el.type === "image" && el.fileId);
  if (images.length === 0) return null;
  const first = images[0];
  const file = files[first.fileId];
  // storage-first 画布里 dataURL 是 oss://bucket/path，浏览器加载不了；
  // 水合时它会签成 storageUrl。优先 storageUrl，回落 base64 dataURL。
  const raw =
    (file?.storageUrl as string | undefined) ??
    (file?.dataURL as string | undefined);
  if (!raw || raw.startsWith("oss://")) return null;
  return { src: raw, count: images.length };
}

export function CanvasAiActionsPanel({ excalidrawApi, accessToken, onClose }: Props) {
  const [activeId, setActiveId] = useState<AiActionId | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // 样机不走 AI 生图：它是确定性合成，贴图由程序算，画面不会被模型重画
  const [mockupSrc, setMockupSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const zh = useMemo(() => {
    if (typeof navigator === "undefined") return true;
    return navigator.language.toLowerCase().startsWith("zh");
  }, []);

  const active = useMemo(
    () => AI_ACTIONS.find((a) => a.id === activeId) ?? null,
    [activeId],
  );

  const selectAction = useCallback((action: AiAction) => {
    setActiveId(action.id);
    setChoices(defaultChoice(action));
    setError(null);
    setNote(null);
  }, []);

  const run = useCallback(async () => {
    if (!active || !excalidrawApi) return;
    const picked = pickSelectedImageSrc(excalidrawApi);
    if (!picked) {
      setError(zh ? "先在画布上选中一张图片" : "Select an image on the canvas first");
      return;
    }

    if (active.id === "mockup") {
      setMockupSrc(picked.src);
      return;
    }

    if (active.engine === "endpoint") {
      // 抠图要专用模型，Look 不自带分割权重（那是几百 MB 的东西，
      // 不该塞进每个用户的安装包里）。引导用户配一条自己的渠道。
      setError(
        zh
          ? "抠图需要一个分割模型。到「设置 → 我的 API」加一条渠道：Replicate，模型填 briaai/rmbg-2.0，鉴权选 Token。"
          : "Background removal needs a segmentation model. Add a channel under Settings → My API: Replicate, model briaai/rmbg-2.0, auth = Token.",
      );
      return;
    }

    setBusy(true);
    setError(null);
    setNote(null);
    try {
      let inputImages = [picked.src];
      let prompt: string;
      let aspectRatio: string | undefined;

      if (active.id === "expand") {
        const ratio = choices.ratio ?? "16:9";
        // 关键：先真扩画布，再让模型补空白区。直接给模型一张原图 + 「扩成 16:9」
        // 的指令，它只会重画一张，原图内容全变。
        const { dataUrl, geometry } = await renderExpandedImage(picked.src, ratio);
        inputImages = [dataUrl];
        aspectRatio = ratio;
        const grewHorizontally = geometry.canvasWidth > geometry.drawWidth;
        prompt = active.buildPrompt!(choices, {
          sides: grewHorizontally
            ? zh
              ? "左右两侧空白区"
              : "the blank left and right margins"
            : zh
              ? "上下两侧空白区"
              : "the blank top and bottom margins",
          ratio,
        })!;
      } else {
        prompt = active.buildPrompt!(choices)!;
      }

      const result = await generateImageDirect(accessToken, prompt, {
        ...(aspectRatio ? { aspectRatio } : {}),
        inputImages,
      });
      const artifact = (result as { image?: unknown; artifact?: unknown }).image ??
        (result as { artifact?: unknown }).artifact;
      if (!artifact) throw new Error(zh ? "上游没返回图片" : "No image returned");
      await insertImageOnCanvas(excalidrawApi, artifact as any);
      setNote(zh ? "已插入画布" : "Inserted");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [active, choices, excalidrawApi, accessToken, zh]);

  return (
    <div className="absolute right-3 top-14 z-30 w-[320px] rounded-xl border border-border bg-card p-3 shadow-[0_10px_32px_-8px_rgba(0,0,0,0.22),0_2px_8px_-2px_rgba(0,0,0,0.08)]">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Sparkles className="size-4 text-brand" />
          {zh ? "AI 操作" : "AI Actions"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={zh ? "关闭" : "Close"}
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {AI_ACTIONS.map((action, index) => {
          // 五个按钮排 2 列会剩一个空格，视觉上像个洞。让最后一个占满整行收口。
          const isLonely = index === AI_ACTIONS.length - 1 && AI_ACTIONS.length % 2 === 1;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => selectAction(action)}
              className={`rounded-lg border px-2 py-2 text-left text-xs transition-colors ${
                isLonely ? "col-span-2" : ""
              } ${
                activeId === action.id
                  ? "border-brand/50 bg-brand-soft font-medium text-foreground"
                  : "border-border bg-background text-foreground/75 hover:bg-muted hover:text-foreground"
              }`}
            >
              {zh ? action.zh : action.en}
            </button>
          );
        })}
      </div>

      {active && (
        <div className="mt-3 grid gap-2 border-t border-border pt-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {zh ? active.hintZh : active.hintEn}
          </p>

          {active.params
            .filter((p) => !p.rendererOnly)
            .map((param) => (
              <label key={param.key} className="grid gap-1">
                <span className="text-[11px] text-muted-foreground">
                  {zh ? param.zh : param.en}
                </span>
                <select
                  value={choices[param.key] ?? ""}
                  onChange={(e) =>
                    setChoices((prev) => ({ ...prev, [param.key]: e.target.value }))
                  }
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                >
                  {param.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {zh ? o.zh : o.en}
                    </option>
                  ))}
                </select>
              </label>
            ))}

          {active.id === "expand" && (
            <label className="grid gap-1">
              <span className="text-[11px] text-muted-foreground">
                {zh ? "目标画幅" : "Target ratio"}
              </span>
              <select
                value={choices.ratio ?? "16:9"}
                onChange={(e) =>
                  setChoices((prev) => ({ ...prev, ratio: e.target.value }))
                }
                className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                {active.params
                  .find((p) => p.key === "ratio")!
                  .options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {zh ? o.zh : o.en}
                    </option>
                  ))}
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={() => void run()}
            disabled={busy}
            className="mt-1 flex h-9 items-center justify-center gap-1.5 rounded-md bg-brand text-xs font-medium text-brand-foreground disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {busy
              ? zh
                ? "处理中…"
                : "Working…"
              : active.id === "mockup"
                ? zh
                  ? "打开样机工作室"
                  : "Open mockup studio"
                : zh
                  ? "执行"
                  : "Run"}
          </button>
        </div>
      )}

      {error && (
        <p className="mt-2 rounded-md bg-destructive/10 px-2 py-1.5 text-[11px] leading-relaxed text-destructive">
          {error}
        </p>
      )}
      {note && (
        <p className="mt-2 text-[11px] text-green-600">{note}</p>
      )}

      {mockupSrc ? (
        <MockupStudio
          productUrl={mockupSrc}
          locale={zh ? "zh" : "en"}
          onClose={() => setMockupSrc(null)}
          onResult={(res) => {
            void insertImageOnCanvas(excalidrawApi!, res.dataUrl as any);
            setMockupSrc(null);
            setNote(zh ? "样机已放到画布" : "Mockup added to canvas");
          }}
        />
      ) : null}
    </div>
  );
}