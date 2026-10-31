"use client";

import { useEffect, useState } from "react";

interface CanvasLineOverlayProps {
  api: any;
  /** Bump on every excalidraw onChange so lines follow drags/zoom. */
  version: number;
}

type Line = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  mx: number;
  my: number;
  label: string;
};

/** Intersection of the segment from rect center toward (tx,ty) with the rect edge. */
function edgePoint(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  tx: number,
  ty: number,
): { x: number; y: number } {
  const cx = rx + rw / 2;
  const cy = ry + rh / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scaleX = dx !== 0 ? rw / 2 / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? rh / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(scaleX, scaleY);
  return { x: cx + dx * s, y: cy + dy * s };
}

/**
 * Lineage connectors (Lovart/TapNow style): a persistent, arrowed connector
 * from each source image's edge to the generated child's edge, labelled with
 * the source's title ("生成自 …"). Pure overlay — pointer-events-none.
 */
export function CanvasLineOverlay({ api, version }: CanvasLineOverlayProps) {
  const [lines, setLines] = useState<Line[]>([]);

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
      const next: Line[] = [];
      for (const el of elements) {
        if (el?.isDeleted || el?.type !== "image") continue;
        const srcIds =
          el?.customData?.loomic?.parentElementIds ??
          el?.customData?.sourceElementIds;
        if (!Array.isArray(srcIds) || srcIds.length === 0) continue;
        for (const sid of srcIds) {
          const src = byId.get(sid);
          if (!src || src.isDeleted) continue;
          const scx = src.x + src.width / 2;
          const scy = src.y + src.height / 2;
          const ecx = el.x + el.width / 2;
          const ecy = el.y + el.height / 2;
          const a = edgePoint(src.x, src.y, src.width, src.height, ecx, ecy);
          const b = edgePoint(el.x, el.y, el.width, el.height, scx, scy);
          const va = toViewport(a.x, a.y);
          const vb = toViewport(b.x, b.y);
          const title =
            (src.customData?.title as string | undefined)?.trim() ||
            (el.customData?.title as string | undefined)?.trim() ||
            "";
          const label = title ? `生成自 ${title}` : "生成自上图";
          next.push({
            x1: va.x,
            y1: va.y,
            x2: vb.x,
            y2: vb.y,
            mx: (va.x + vb.x) / 2,
            my: (va.y + vb.y) / 2,
            label,
          });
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
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <marker
          id="lineage-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" className="fill-accent" />
        </marker>
      </defs>
      {lines.map((l, i) => {
        const mx = (l.x1 + l.x2) / 2;
        const my = (l.y1 + l.y2) / 2;
        const labelW = Math.max(76, l.label.length * 12 + 18);
        return (
          <g key={i}>
            {/* soft glow underlay */}
            <path
              d={`M ${l.x1} ${l.y1} Q ${mx} ${my}, ${l.x2} ${l.y2}`}
              stroke="currentColor"
              className="text-accent/15"
              strokeWidth={6}
              fill="none"
            />
            {/* main connector */}
            <path
              d={`M ${l.x1} ${l.y1} Q ${mx} ${my}, ${l.x2} ${l.y2}`}
              stroke="currentColor"
              className="text-accent"
              strokeWidth={2}
              fill="none"
              markerEnd="url(#lineage-arrow)"
            />
            {/* source anchor ring */}
            <circle
              cx={l.x1}
              cy={l.y1}
              r={4}
              className="fill-accent stroke-background"
              strokeWidth={1.5}
            />
            {/* label pill */}
            <g transform={`translate(${l.mx}, ${l.my})`}>
              <rect
                x={-labelW / 2}
                y={-11}
                width={labelW}
                height={22}
                rx={11}
                className="fill-card stroke-border"
                strokeWidth={1}
              />
              <text
                textAnchor="middle"
                y={4}
                className="fill-foreground"
                style={{ fontSize: 11, fontWeight: 500 }}
              >
                {l.label}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
