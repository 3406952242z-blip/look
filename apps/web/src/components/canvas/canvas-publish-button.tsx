"use client";

import { Check, Loader2, Upload } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { prepareFilesForExport } from "@/lib/canvas-export-files";
import { createWork, uploadWorkCover } from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";

/** blob → data URL。FileReader 比 FileReader.readAsDataURL 更老也更稳，
 *  这里不用 `await blob.arrayBuffer()` 转 base64 是为了避开大图的内存翻倍。 */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(blob);
  });
}

/**
 * 画布 → 作品集。
 *
 * 封面走 2× PNG（和手动导出的「2× 高清」一致），发布时现导现传，
 * 不缓存中间产物：画布随时在改，缓存下来的封面第二天就是去年的样子。
 */
export function CanvasPublishButton({
  excalidrawApi,
  canvasName,
}: {
  excalidrawApi: any;
  canvasName?: string | undefined;
}) {
  const { session } = useAuth();
  const { t } = useLocale();

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const close = () => {
    if (busy) return;
    setOpen(false);
    setError(null);
    setDone(false);
  };

  const handlePublish = async () => {
    const token = session?.access_token;
    if (!token || busy) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(t("起个名字，之后才知道这件是哪张"));
      return;
    }

    const elements = (excalidrawApi?.getSceneElements?.() ?? []).filter(
      (el: { isDeleted?: boolean }) => !el.isDeleted,
    );
    if (elements.length === 0) {
      setError(t("画布上还没有图，先做点什么再发布"));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { exportToBlob } = await import("@excalidraw/excalidraw");

      // 画布上的图是网关签名 URL，不是 data:；原样交给 exportToBlob 会卡在读图，
      // 表现是永久「发布中」且没有任何请求发出。必须先转成真 data URL。
      const { files } = await prepareFilesForExport(excalidrawApi);

      // 元素多的时候 exportToBlob 会长时间不返回，而且它是主线程合成 canvas：
      // 画布里塞了十几张 1024² 图时 @2× 会算出 5000×3000 的画布，同步阻塞几十秒，
      // setTimeout 连排都排不上队（超时在这里救不了）。所以尺寸必须封顶：
      // 长边最多 1600px，等比缩。1600 在作品集卡片里（最大约 340px 宽）绰绰有余，
      // 而 5000px 除了拖死主线程什么也没多给。
      const MAX_EDGE = 1600;
      const exportOnce = (requestedScale: number) =>
        Promise.race([
          exportToBlob({
            elements,
            // appState 只给导出相关的两项：整个 getAppState() 展开进去会带上
            // 协作/滚动/UI 状态，对合成毫无用处还可能拖慢。
            appState: {
              exportBackground: true,
              viewBackgroundColor: "#ffffff",
            },
            files,
            mimeType: "image/png",
            exportPadding: 16,
            getDimensions: (width: number, height: number) => {
              const longest = Math.max(width, height) || 1;
              const scale = Math.min(requestedScale, MAX_EDGE / longest);
              return {
                width: Math.max(1, Math.round(width * scale)),
                height: Math.max(1, Math.round(height * scale)),
                scale,
              };
            },
          }),
          new Promise<never>((_, reject) =>
            window.setTimeout(
              () => reject(new Error("export_timeout")),
              20000,
            ),
          ),
        ]);

      let blob: Blob;
      try {
        blob = await exportOnce(2);
      } catch {
        // 2× 被封顶后其实和 1× 差别不大，但主线程真的卡住时降档仍有意义：
        // 至少下一次合成的像素量更少。
        blob = await exportOnce(1);
      }

      const dataUrl = await blobToDataUrl(blob);
      const { url } = await uploadWorkCover(token, dataUrl);
      await createWork(token, {
        title: cleanTitle,
        imageUrl: url,
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setDone(true);
      setTitle("");
      setDescription("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(
        message === "export_timeout"
          ? t("导出超时，请重试")
          : message || t("发布失败，再试一次"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTitle(canvasName?.trim() ?? "");
          setOpen(true);
        }}
        title={t("发布到作品集")}
        aria-label={t("发布到作品集")}
        className="flex h-9 items-center gap-1.5 rounded-full border-[0.5px] border-border bg-card px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-accent"
      >
        <Upload className="size-3.5" aria-hidden="true" />
        {t("发布")}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={t("发布到作品集")}
            onClick={close}
          >
            <div
              className="w-full max-w-[420px] rounded-xl border border-border bg-card p-5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-[15px] font-semibold text-foreground">
                {t("发布到作品集")}
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                {t("把当前画面导成一张图存进作品集。之后改了画布，这一件不会跟着变。")}
              </p>

              <label className="mt-4 block text-[12px] font-medium text-foreground">
                {t("作品标题")}
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("给这件作品起个名字")}
                  maxLength={160}
                  className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-[13px] text-foreground outline-none focus:border-accent"
                />
              </label>

              <label className="mt-3 block text-[12px] font-medium text-foreground">
                {t("说明")}
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("一句话说明做过什么（可选）")}
                  maxLength={2000}
                  rows={2}
                  className="mt-1.5 w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-[13px] text-foreground outline-none focus:border-accent"
                />
              </label>

              {error && (
                <p className="mt-3 text-[13px] text-destructive">{error}</p>
              )}
              {done && (
                <p className="mt-3 flex items-center gap-1.5 text-[13px] text-foreground">
                  <Check className="size-4" aria-hidden="true" />
                  {t("已发布到作品集")}
                </p>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
                  {done ? t("关闭") : t("取消")}
                </Button>
                {!done && (
                  <Button
                    size="sm"
                    onClick={() => void handlePublish()}
                    disabled={busy || !title.trim()}
                  >
                    {busy ? (
                      <>
                        <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                        {t("发布中…")}
                      </>
                    ) : (
                      t("发布")
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}