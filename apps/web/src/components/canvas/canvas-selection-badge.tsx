"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";

interface CanvasSelectionBadgeProps {
  api: any;
  /** Bump on every excalidraw onChange. */
  version: number;
}

type Badge = {
  x: number;
  y: number;
  title: string;
  dims: string;
  isAI: boolean;
  model: string;
};

/**
 * Lovart-style selection badge: when a single element is selected, show its
 * semantic title, exact canvas size and an "AI生成" chip pinned above the
 * selection box (viewport coords). Pure overlay — pointer-events-none.
 */
export function CanvasSelectionBadge({
  api,
  version,
}: CanvasSelectionBadgeProps) {
  const { t } = useLocale();
  const [badge, setBadge] = useState<Badge | null>(null);

  useEffect(() => {
    if (!api) return;
    try {
      const app = api.getAppState();
      const zoom = app?.zoom?.value ?? 1;
      const selected = api.getSceneElements?.().filter((el: any) => {
        if (el.isDeleted) return false;
        const ids = app?.selectedElementIds ?? {};
        return !!ids[el.id];
      });
      if (!selected || selected.length !== 1) {
        setBadge(null);
        return;
      }
      const el = selected[0];
      const cd = el.customData ?? {};
      const title = (cd.title as string | undefined)?.trim();
      const dims = `${Math.round(el.width)} × ${Math.round(el.height)}`;
      const isAI =
        cd.source === "generated" ||
        !!cd.sourceElementIds?.length ||
        !!cd.loomic?.parentElementIds?.length;
      const vx = (el.x + (app?.scrollX ?? 0)) * zoom + (app?.offsetLeft ?? 0);
      const vy =
        (el.y + (app?.scrollY ?? 0)) * zoom + (app?.offsetTop ?? 0) - 30;
      const rawModel =
        (cd.loomic?.model as string | undefined) ||
        (cd.model as string | undefined) ||
        "";
      setBadge({
        x: vx,
        y: Math.max(8, vy),
        title: title || "",
        dims,
        isAI,
        model: rawModel ? (rawModel.split("/").pop() ?? rawModel) : "",
      });
    } catch {
      /* mid-teardown */
    }
  }, [api, version]);

  if (!badge) return null;

  return (
    <div
      className="pointer-events-none absolute z-30 flex items-center gap-1.5 whitespace-nowrap rounded-md border-[0.5px] border-border bg-card/95 px-2 py-1 text-[11px] shadow-card backdrop-blur"
      style={{ left: badge.x, top: badge.y }}
      aria-hidden="true"
    >
      {badge.isAI && (
        <span className="rounded bg-accent px-1 py-px text-[9px] font-semibold text-accent-foreground">
          {t("AI生成")}
        </span>
      )}
      {badge.title && (
        <span className="max-w-[220px] truncate font-medium text-foreground">
          {badge.title}
        </span>
      )}
      {badge.model && (
        <span className="rounded bg-muted px-1 py-px text-[10px] text-muted-foreground">
          {badge.model}
        </span>
      )}
      <span className="tabular-nums text-muted-foreground">{badge.dims}</span>
    </div>
  );
}
