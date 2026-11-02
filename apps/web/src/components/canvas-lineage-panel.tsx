"use client";

import { useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type LineageElement,
  buildLineageGraph,
  getLineageParentIds,
  spreadElements,
  stackElements,
} from "../lib/lineage";

type Props = { api: any; open: boolean; onClose: () => void };

type ImageItem = LineageElement & { type: "image"; fileId?: string };

function label(element: LineageElement): string {
  const title = element.customData?.title;
  if (typeof title === "string" && title.trim()) return title.trim();
  return `${element.type ?? "element"} · ${element.id.slice(0, 6)}`;
}

function provenance(element: LineageElement): Record<string, unknown> {
  const customData = element.customData ?? {};
  const loomic =
    (customData.loomic as Record<string, unknown> | undefined) ?? {};
  return {
    ...(customData.source !== undefined ? { source: customData.source } : {}),
    ...(customData.model !== undefined ? { model: customData.model } : {}),
    ...(customData.prompt !== undefined ? { prompt: customData.prompt } : {}),
    ...loomic,
  };
}

function formatTime(value: unknown): string {
  if (typeof value !== "string") return "未知时间";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

function parentLabels(
  ids: string[],
  byId: Map<string, LineageElement>,
): string {
  return ids
    .map((id) => label(byId.get(id) ?? { id, type: "element" }))
    .join("、");
}

export function CanvasLineagePanel({ api, open, onClose }: Props) {
  const { t } = useLocale();
  const [elements, setElements] = useState<LineageElement[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const refresh = useCallback(() => {
    if (!api) return;
    const scene = (api.getSceneElements?.() ?? []).filter(
      (element: LineageElement) => !element.isDeleted,
    );
    setElements(scene);
    const selected = api.getAppState?.()?.selectedElementIds ?? {};
    setSelectedIds(Object.keys(selected).filter((id) => selected[id]));
  }, [api]);

  useEffect(() => {
    if (!open || !api) return;
    refresh();
    const unsubscribe = api.onChange?.(refresh);
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [open, api, refresh]);

  const graph = useMemo(() => buildLineageGraph(elements), [elements]);
  const images = useMemo(
    () => elements.filter((element) => element.type === "image") as ImageItem[],
    [elements],
  );
  const selected = useMemo(
    () => elements.filter((element) => selectedIds.includes(element.id)),
    [elements, selectedIds],
  );
  const compare = useMemo(
    () => images.filter((element) => compareIds.includes(element.id)),
    [images, compareIds],
  );

  const focus = useCallback(
    (ids: string[]) => {
      if (!api || ids.length === 0) return;
      const chosen = elements.filter((element) => ids.includes(element.id));
      api.updateScene?.({
        appState: {
          selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])),
        },
      });
      api.scrollToContent?.(chosen, { fitToViewport: true, animate: true });
    },
    [api, elements],
  );

  const applyLayout = useCallback(
    (next: LineageElement[]) => {
      if (!api) return;
      const byId = new Map(next.map((element) => [element.id, element]));
      const scene = (api.getSceneElements?.() ?? []).map(
        (element: LineageElement) => byId.get(element.id) ?? element,
      );
      api.updateScene?.({ elements: scene, captureUpdate: "UNDOABLE" });
      refresh();
    },
    [api, refresh],
  );

  const toggleCompare = (id: string) =>
    setCompareIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length < 2
          ? [...current, id]
          : [current[1]!, id],
    );

  const download = useCallback(
    (item: ImageItem) => {
      const file = api?.getFiles?.()?.[item.fileId ?? ""];
      const url =
        file?.dataURL ?? (item.customData?.storageUrl as string | undefined);
      if (!url) return;
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${label(item).replace(/[^\w\u4e00-\u9fff-]+/g, "-") || "image"}.png`;
      anchor.click();
    },
    [api],
  );

  const batchDownload = () =>
    selected
      .filter((element): element is ImageItem => element.type === "image")
      .forEach(download);
  const stack = () => {
    if (selected.length < 2) return;
    const stackId = `loomic-stack-${Date.now().toString(36)}`;
    applyLayout(stackElements(selected, stackId));
  };
  const spread = () => applyLayout(spreadElements(selected));

  if (!open) return null;
  return (
    <aside
      className="absolute right-3 top-14 z-40 flex max-h-[calc(100%-7rem)] w-[340px] flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-2xl backdrop-blur"
      aria-label={t("来源与版本")}
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">{t("来源 / 版本")}</h2>
          <p className="text-[11px] text-muted-foreground">
            {images.length} 张图片 · {graph.childrenById.size} 个来源
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
        >
          {t("关闭")}
        </button>
      </header>
      <div className="flex flex-wrap gap-1.5 border-b border-border px-3 py-2">
        <button
          type="button"
          disabled={selected.length < 2}
          onClick={stack}
          className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
        >
          {t("堆叠")}
        </button>
        <button
          type="button"
          disabled={selected.length === 0}
          onClick={spread}
          className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
        >
          {t("展开")}
        </button>
        <button
          type="button"
          disabled={selected.length === 0}
          onClick={batchDownload}
          className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
        >
          {t("下载所选")}
        </button>
        <span className="ml-auto text-[11px] text-muted-foreground">
          选中 {selected.length}
        </span>
      </div>
      {compare.length === 2 && (
        <section className="border-b border-border px-3 py-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium">{t("两版对比")}</span>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-[11px] text-muted-foreground"
            >
              {t("清除")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {compare.map((item) => {
              const src =
                api?.getFiles?.()?.[item.fileId ?? ""]?.dataURL ??
                item.customData?.storageUrl;
              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => focus([item.id])}
                  className="overflow-hidden rounded-lg border text-left"
                >
                  <div className="aspect-square bg-muted">
                    {typeof src === "string" && (
                      <img
                        src={src}
                        alt={label(item)}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <span className="block truncate px-1.5 py-1 text-[10px]">
                    {label(item)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {images.length === 0 ? (
          <p className="px-2 py-8 text-center text-xs text-muted-foreground">
            {t("暂无生成图片")}
          </p>
        ) : (
          images
            .slice()
            .reverse()
            .map((item) => {
              const info = provenance(item);
              const parents =
                graph.parentsById.get(item.id) ?? getLineageParentIds(item);
              const children = graph.childrenById.get(item.id) ?? [];
              return (
                <article
                  key={item.id}
                  className={`mb-2 rounded-xl border p-2 ${selectedIds.includes(item.id) ? "border-accent bg-accent text-accent-foreground/5" : "border-border"}`}
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => focus([item.id])}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-medium">
                        {label(item)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted-foreground">
                        {typeof info.model === "string"
                          ? info.model
                          : "未记录模型"}{" "}
                        ·{" "}
                        {typeof info.source === "string"
                          ? info.source
                          : "来源未记录"}{" "}
                        · {formatTime(info.createdAt ?? item.updated)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompare(item.id)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] ${compareIds.includes(item.id) ? "bg-accent text-accent-foreground" : ""}`}
                    >
                      {t("对比")}
                    </button>
                    <button
                      type="button"
                      onClick={() => download(item)}
                      className="rounded border px-1.5 py-0.5 text-[10px]"
                    >
                      {t("下载")}
                    </button>
                  </div>
                  {typeof info.prompt === "string" && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                      {info.prompt}
                    </p>
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-1 text-[10px]">
                    <button
                      type="button"
                      disabled={!parents.length}
                      onClick={() => focus(parents)}
                      className="truncate rounded bg-muted px-1.5 py-1 text-left disabled:opacity-40"
                      title={parentLabels(parents, graph.elementsById)}
                    >
                      父元素 {parents.length}
                      {parents.length > 0
                        ? ` · ${parentLabels(parents, graph.elementsById)}`
                        : ""}
                    </button>
                    <button
                      type="button"
                      disabled={!children.length}
                      onClick={() => focus(children)}
                      className="truncate rounded bg-muted px-1.5 py-1 text-left disabled:opacity-40"
                      title={parentLabels(children, graph.elementsById)}
                    >
                      子版本 {children.length}
                      {children.length > 0
                        ? ` · ${parentLabels(children, graph.elementsById)}`
                        : ""}
                    </button>
                  </div>
                </article>
              );
            })
        )}
      </div>
    </aside>
  );
}
