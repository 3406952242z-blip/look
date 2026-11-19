"use client";

import { useCallback, useEffect, useRef } from "react";

interface CanvasMinimapProps {
  api: any;
  /** Bump on excalidraw change so the map stays live. */
  version: number;
}

const MAP_W = 168;
const MAP_H = 116;
const PAD = 10;

/**
 * TapNow-style minimap: bird's-eye element distribution plus a live viewport
 * frame. Click or drag anywhere on the map to fly the canvas there.
 */
export function CanvasMinimap({ api, version }: CanvasMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  // Shared scene<->map transform for render + interaction
  const getTransform = useCallback(() => {
    if (!api) return null;
    const app = api.getAppState();
    const zoom = app?.zoom?.value ?? 1;
    const elements = (api.getSceneElements() as any[]) ?? [];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const el of elements) {
      if (el?.isDeleted) continue;
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + (el.width ?? 0));
      maxY = Math.max(maxY, el.y + (el.height ?? 0));
    }
    if (!Number.isFinite(minX)) {
      minX = -800;
      minY = -600;
      maxX = 800;
      maxY = 600;
    }
    // Include the current viewport in the bounds so the frame is always visible
    const vp = {
      x: -(app?.scrollX ?? 0),
      y: -(app?.scrollY ?? 0),
      w: (app?.width ?? 800) / zoom,
      h: (app?.height ?? 600) / zoom,
    };
    minX = Math.min(minX, vp.x);
    minY = Math.min(minY, vp.y);
    maxX = Math.max(maxX, vp.x + vp.w);
    maxY = Math.max(maxY, vp.y + vp.h);
    const bw = maxX - minX || 1;
    const bh = maxY - minY || 1;
    const scale = Math.min((MAP_W - PAD * 2) / bw, (MAP_H - PAD * 2) / bh);
    const offX = PAD + (MAP_W - PAD * 2 - bw * scale) / 2;
    const offY = PAD + (MAP_H - PAD * 2 - bh * scale) / 2;
    return {
      elements,
      zoom,
      vp,
      scale,
      offX,
      offY,
      minX,
      minY,
      toMap: (sx: number, sy: number) => ({
        x: offX + (sx - minX) * scale,
        y: offY + (sy - minY) * scale,
      }),
    };
  }, [api, version]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !api) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const t = getTransform();
    if (!t) return;
    const style = getComputedStyle(canvas);
    const fg = style.getPropertyValue("--mm-fg") || "rgba(120,120,130,0.55)";
    const vpStroke = style.getPropertyValue("--mm-vp") || "rgba(80,80,90,0.9)";
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    for (const el of t.elements) {
      if (el?.isDeleted) continue;
      const p = t.toMap(el.x, el.y);
      const w = Math.max((el.width ?? 4) * t.scale, 2);
      const h = Math.max((el.height ?? 4) * t.scale, 2);
      ctx.fillStyle = el.type === "image" ? "rgba(120,120,130,0.75)" : fg;
      ctx.fillRect(p.x, p.y, w, h);
    }
    const vpTopLeft = t.toMap(t.vp.x, t.vp.y);
    ctx.strokeStyle = vpStroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      vpTopLeft.x,
      vpTopLeft.y,
      t.vp.w * t.scale,
      t.vp.h * t.scale,
    );
  }, [api, version, getTransform]);

  const flyTo = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !api) return;
      const rect = canvas.getBoundingClientRect();
      const t = getTransform();
      if (!t) return;
      const mapX = clientX - rect.left;
      const mapY = clientY - rect.top;
      // invert toMap: scene = (map - offset) / scale + bounds-min
      const sceneX = (mapX - t.offX) / t.scale + t.minX;
      const sceneY = (mapY - t.offY) / t.scale + t.minY;
      const app = api.getAppState();
      const zoom = app?.zoom?.value ?? 1;
      const newScrollX = sceneX - (app?.width ?? 800) / zoom / 2;
      const newScrollY = sceneY - (app?.height ?? 600) / zoom / 2;
      try {
        api.updateScene({
          appState: { scrollX: newScrollX, scrollY: newScrollY },
        });
      } catch (err) {
        console.warn("[minimap] flyTo failed:", err);
      }
    },
    [api, getTransform],
  );

  return (
    // 窄屏隐藏：390 宽下这块 168x116 的缩略图占掉 43% 屏宽，还被底栏压住一角，
    // 两者叠在一起谁都点不准。桌面端保留，手机上先不显示。
    <div
      className="absolute bottom-4 right-4 z-[6] hidden overflow-hidden rounded-xl border bg-card/80 shadow-lg backdrop-blur sm:block"
      style={
        {
          "--mm-fg": "color-mix(in oklab, var(--foreground) 45%, transparent)",
          "--mm-vp": "color-mix(in oklab, var(--foreground) 80%, transparent)",
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        draggingRef.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        flyTo(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) flyTo(e.clientX, e.clientY);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
    >
      <canvas
        ref={canvasRef}
        width={MAP_W}
        height={MAP_H}
        style={{
          width: MAP_W,
          height: MAP_H,
          display: "block",
          cursor: "pointer",
        }}
      />
    </div>
  );
}
