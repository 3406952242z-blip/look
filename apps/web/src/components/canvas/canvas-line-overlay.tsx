"use client";

import { useEffect, useState } from "react";

interface CanvasLineOverlayProps {
  api: any;
  /** Bump on every excalidraw onChange so lines follow drags/zoom. */
  version: number;
}

/**
 * Provenance lines (TapNow-style): draws a dashed bezier from each element's
 * recorded sources (customData.sourceElementIds) to the element itself.
 * Pure overlay — pointer-events-none, does not affect Excalidraw.
 */
export function CanvasLineOverlay({ api, version }: CanvasLineOverlayProps) {
  const [lines, setLines] = useState<
    { x1: number; y1: number; x2: number; y2: number }[]
  >([]);

  useEffect(() => {
    if (!api) return;
    try {
      const app = api.getAppState();
      const zoom = app?.zoom?.value ?? 1;
      const elements = api.getSceneElements() as any[];
      const byId = new Map(elements.map((el) => [el.id, el]));
      const toViewport = (sx: number, sy: number) => ({
        x: (sx + (app?.scrollX ?? 0)) * zoom + (app?.offsetLeft ?? 0),
        y: (sy + (app?.scrollY ?? 0)) * zoom + (app?.offsetTop ?? 0),
      });
      const next: { x1: number; y1: number; x2: number; y2: number }[] = [];
      for (const el of elements) {
        if (el?.isDeleted) continue;
        const srcIds = el?.customData?.sourceElementIds;
        if (!Array.isArray(srcIds) || srcIds.length === 0) continue;
        for (const sid of srcIds) {
          const src = byId.get(sid);
          if (!src || src.isDeleted) continue;
          const a = toViewport(src.x + src.width / 2, src.y + src.height / 2);
          const b = toViewport(el.x + el.width / 2, el.y + el.height / 2);
          next.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      }
      setLines(next);
    } catch {
      /* api may be mid-teardown */
    }
  }, [api, version]);

  if (lines.length === 0) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {lines.map((l, i) => {
        const mx = (l.x1 + l.x2) / 2;
        return (
          <g key={i}>
            <path
              d={`M ${l.x1} ${l.y1} C ${mx} ${l.y1}, ${mx} ${l.y2}, ${l.x2} ${l.y2}`}
              stroke="currentColor"
              className="text-foreground/35"
              strokeWidth={1.5}
              strokeDasharray="6 5"
              fill="none"
            />
            <circle cx={l.x2} cy={l.y2} r={3.5} className="fill-foreground/45" />
          </g>
        );
      })}
    </svg>
  );
}
