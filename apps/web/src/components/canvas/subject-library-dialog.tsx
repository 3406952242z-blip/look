"use client";

import { Modal } from "@/components/ui/modal";

/**
 * SubjectLibraryDialog — P1 主体库
 *
 * 列出已保存的主体（产品/人物），可一键「用它生成」：以主体图为参考图
 * 走图片编辑接口（gpt-image 多图参考），把主体放到新场景里并保持外观
 * 一致。结果自动落到画布。也可删除主体。
 */

import { useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
  getViewportCenter,
} from "@/lib/canvas-elements";
import {
  type SubjectAsset,
  deleteSubject,
  editImageDirect,
  listSubjects,
} from "@/lib/server-api";

const CATEGORY_LABEL: Record<string, string> = {
  product: "产品",
  character: "角色",
  other: "主体",
};

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

export function SubjectLibraryDialog({
  accessToken,
  excalidrawApi,
  onClose,
}: {
  accessToken: string;
  excalidrawApi: any;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [subjects, setSubjects] = useState<SubjectAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<SubjectAsset | null>(null);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const load = useCallback(() => {
    listSubjects(accessToken)
      .then((r) => setSubjects(r.subjects))
      .catch((e) => setError(e instanceof Error ? e.message : "加载失败"));
  }, [accessToken]);

  useEffect(() => {
    load();
  }, [load]);

  const handleGenerate = useCallback(async () => {
    if (!active?.url || !prompt.trim() || loading) return;
    setLoading(true);
    setGenError(null);
    setProgress("下载主体图…");
    try {
      const subjectDataUrl = await fetchAsDataURL(active.url);
      setProgress("生成中…（约 30-90 秒）");
      const result = await editImageDirect(accessToken, {
        prompt: `保持画面中的主体（${active.name}）外观、比例、材质与细节完全一致，只改变场景与背景。${prompt.trim()}`,
        image: subjectDataUrl,
        model: "openai-official/gpt-image-2",
        quality: "hd",
      });
      setProgress("落画布…");
      const dataURL = await fetchAsDataURL(result.url);
      const fileId = generateId();
      excalidrawApi.addFiles([
        { id: fileId, dataURL, mimeType: result.mimeType, created: Date.now() },
      ]);
      const center = getViewportCenter(excalidrawApi.getAppState());
      const elW = 420;
      const elH = Math.round(
        elW / (result.height > 0 ? result.width / result.height : 1),
      );
      const element = createExcalidrawImageElement({
        fileId,
        x: center.x - elW / 2,
        y: center.y - elH / 2,
        width: elW,
        height: elH,
        title: `${active.name}: ${prompt.trim().slice(0, 40)}`,
        source: "generated",
        storageUrl: result.url,
      });
      excalidrawApi.updateScene({
        elements: [...excalidrawApi.getSceneElements(), element],
        captureUpdate: "IMMEDIATELY",
      });
      onClose();
    } catch (e) {
      console.error("[subject-generate] failed:", e);
      setGenError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }, [active, prompt, loading, accessToken, excalidrawApi, onClose]);

  const handleDelete = async (id: string) => {
    try {
      await deleteSubject(accessToken, id);
      load();
    } catch (e) {
      console.error("[subject-delete] failed:", e);
    }
  };

  return createPortal(
    <Modal open onClose={onClose}>
      <div className="w-[560px] max-w-[95vw] rounded-2xl border-[0.5px] border-border bg-card p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            {t("主体库")}
          </h3>
          <button
            type="button"
            onClick={() => !loading && onClose()}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            关闭
          </button>
        </div>

        {!active ? (
          <>
            <p className="mb-3 text-xs text-muted-foreground">
              选一个主体开始生成：AI
              会锁定它的外观，只换场景。在画布上选中图片点
              「存为主体」即可加入。
            </p>
            {error && (
              <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
                {error}
              </div>
            )}
            <div className="max-h-[380px] overflow-y-auto">
              {subjects === null ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  加载中…
                </div>
              ) : subjects.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  还没有主体。在画布上选中一张图片，点下方的「存为主体」。
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {subjects.map((s) => (
                    <div
                      key={s.id}
                      className="group relative overflow-hidden rounded-lg border border-border"
                    >
                      {s.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={s.url}
                          alt={s.name}
                          className="h-28 w-full object-cover"
                        />
                      ) : (
                        <div className="h-28 w-full bg-muted" />
                      )}
                      <div className="px-1.5 py-1">
                        <div className="truncate text-xs text-foreground">
                          {s.name}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {CATEGORY_LABEL[s.category] ?? s.category}
                        </div>
                      </div>
                      <div className="absolute inset-x-0 bottom-0 flex gap-1 bg-gradient-to-t from-black/60 to-transparent p-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setActive(s);
                            setPrompt("");
                            setGenError(null);
                          }}
                          className="flex-1 rounded bg-accent px-1 py-0.5 text-[11px] font-medium text-accent-foreground"
                        >
                          用它生成
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(s.id)}
                          className="rounded bg-black/50 px-1.5 py-0.5 text-[11px] text-white"
                        >
                          删
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="mb-3 flex items-center gap-3">
              {active.url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={active.url}
                  alt={active.name}
                  className="h-20 w-20 rounded-lg border border-border object-cover"
                />
              )}
              <div>
                <div className="text-sm font-medium text-foreground">
                  {active.name}
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setActive(null)}
                  className="mt-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  ← 换一个主体
                </button>
              </div>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={loading}
              placeholder={t(
                "描述新场景，如：放在雪山下的木桌上，晨光逆光，产品摄影",
              )}
              className="mb-2 h-20 w-full resize-none rounded-lg border border-border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {active.category === "character" && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {[
                  {
                    label: "正面视图",
                    preset:
                      "生成该角色的标准正面视图：中性站姿，双臂自然下垂，纯浅灰背景，全身入画，角色外观（发型、脸型、服装、配色）必须与参考图完全一致",
                  },
                  {
                    label: "侧面视图",
                    preset:
                      "生成该角色的标准侧面视图（90 度侧身），中性站姿，纯浅灰背景，全身入画，角色外观必须与参考图完全一致",
                  },
                  {
                    label: "全身立绘",
                    preset:
                      "生成该角色的全身立绘：四分之三角度，动态自然站姿，纯浅灰背景，角色外观必须与参考图完全一致",
                  },
                ].map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    disabled={loading}
                    onClick={() => setPrompt(a.preset)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
            {genError && (
              <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
                {genError}
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {progress ?? ""}
              </span>
              <button
                type="button"
                disabled={!prompt.trim() || loading}
                onClick={() => void handleGenerate()}
                className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
              >
                {loading ? "生成中…" : "生成"}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>,
    document.body,
  );
}
