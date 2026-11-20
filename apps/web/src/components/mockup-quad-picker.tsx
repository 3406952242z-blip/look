"use client";

/**
 * MockupQuadPicker — 在任意照片上点出屏幕四角，作为自定义样机模板。
 *
 * 为什么必须有这个：
 *   内置模板的四角是我一次性标定的，只对那几张图成立。用户拿自己的
 *   实拍照片（桌上那台旧 MacBook、手里的手机、展厅里的海报）过来，
 *   没有标定工具就只能干瞪眼。自动检测做不可靠 —— 白屏旁边挨着白窗帘、
 *   深屏上半截有反光，亮度阈值法两头不讨好（实测溢出 88px 才发现标错）。
 *   人眼点四下是最稳的，而且用户自己看得见对不对。
 *
 * 交互约定：
 *   - 点四次，顺序固定 TL → TR → BR → BL。顺序错了贴图会转 90°/翻转。
 *   - 点满四个之后，点任意一个角可以重新拖，拖的时候实时吸附。
 *   - 显示顺序编号，用户不用记顺序。
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export interface Point {
  x: number;
  y: number;
}

const ORDER_LABEL = ["左上", "右上", "右下", "左下"];
const ORDER_HINT = ["从屏幕左上角开始", "右上角", "右下角", "最后左下角"];

interface MockupQuadPickerProps {
  /** 底图地址（objectURL 或 http URL） */
  imageUrl: string;
  /** 底图原始尺寸，坐标按这个尺寸记 */
  imageWidth: number;
  imageHeight: number;
  /** 已有点位（重新编辑时传入） */
  value?: Point[];
  /** 点位变化。四个点齐全后才回调满 4 个 */
  onChange: (points: Point[]) => void;
  locale: "zh" | "en";
  className?: string;
}

export function MockupQuadPicker({
  imageUrl,
  imageWidth,
  imageHeight,
  value,
  onChange,
  locale,
  className,
}: MockupQuadPickerProps) {
  const zh = locale === "zh";
  const wrapRef = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState<Point[]>(value ?? []);
  const [dragging, setDragging] = useState<number | null>(null);
  const [box, setBox] = useState({ w: 1, h: 1 });

  // 容器尺寸变了要重算 —— 点位存的是「底图原始像素」，显示时才缩放
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setBox({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(box.w / imageWidth, box.h / imageHeight) || 1;
  const shownW = imageWidth * scale;
  const shownH = imageHeight * scale;
  const offsetX = (box.w - shownW) / 2;
  const offsetY = (box.h - shownH) / 2;

  /** 屏幕坐标 → 底图原始像素 */
  const toImage = useCallback(
    (clientX: number, clientY: number): Point => {
      const el = wrapRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      const px = (clientX - rect.left - offsetX) / scale;
      const py = (clientY - rect.top - offsetY) / scale;
      return {
        x: Math.max(0, Math.min(imageWidth, Math.round(px))),
        y: Math.max(0, Math.min(imageHeight, Math.round(py))),
      };
    },
    [imageWidth, imageHeight, offsetX, offsetY, scale],
  );

  const commit = useCallback(
    (next: Point[]) => {
      setPoints(next);
      if (next.length === 4) onChange(next);
    },
    [onChange],
  );

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragging !== null) return;
    // 点已有点附近 = 开始拖那个点，不算新增
    const p = toImage(e.clientX, e.clientY);
    const hit = points.findIndex(
      (pt) => Math.hypot(pt.x - p.x, pt.y - p.y) * scale < 22,
    );
    if (hit >= 0) {
      setDragging(hit);
      return;
    }
    if (points.length >= 4) return;
    commit([...points, p]);
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragging === null) return;
    const p = toImage(e.clientX, e.clientY);
    const next = [...points];
    next[dragging] = p;
    commit(next);
  };

  const handleUp = () => setDragging(null);

  const reset = () => commit([]);
  const undo = () => commit(points.slice(0, -1));

  // 已经点满四个时，把四边形描出来 —— 能一眼看出是否包住了屏幕
  const polygon = points.length === 4 ? points : null;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div
        ref={wrapRef}
        role="application"
        aria-label={zh ? "在照片上点出屏幕四角" : "Pick the four screen corners"}
        onClick={handleClick}
        onMouseMove={handleMove}
        onMouseUp={handleUp}
        onMouseLeave={handleUp}
        className={cn(
          "relative w-full overflow-hidden rounded-lg border bg-muted/40",
          dragging !== null ? "cursor-grabbing" : points.length < 4 ? "cursor-crosshair" : "cursor-default",
        )}
        style={{ height: "clamp(260px, 46vh, 520px)" }}
      >
        {/* 底图 */}
        <img
          src={imageUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute select-none"
          style={{ left: offsetX, top: offsetY, width: shownW, height: shownH }}
        />

        <svg
          className="pointer-events-none absolute inset-0"
          width={box.w}
          height={box.h}
          aria-hidden
        >
          {polygon ? (
            <polygon
              points={polygon
                .map((p) => `${p.x * scale + offsetX},${p.y * scale + offsetY}`)
                .join(" ")}
              fill="oklch(0.845 0.165 95 / 0.12)"
              stroke="oklch(0.845 0.165 95)"
              strokeWidth={2}
            />
          ) : null}
          {points.length >= 2 && !polygon ? (
            <polyline
              points={points
                .map((p) => `${p.x * scale + offsetX},${p.y * scale + offsetY}`)
                .join(" ")}
              fill="none"
              stroke="oklch(0.845 0.165 95)"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          ) : null}
        </svg>

        {/* 角点手柄 */}
        {points.map((p, i) => (
          <div
            key={i}
            className="pointer-events-none absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[oklch(0.845_0.165_95)] text-[11px] font-semibold text-[oklch(0.2_0.02_100)] shadow-md ring-2 ring-white"
            style={{ left: p.x * scale + offsetX, top: p.y * scale + offsetY }}
          >
            {i + 1}
          </div>
        ))}

        {/* 进度提示 */}
        {points.length < 4 ? (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center p-2">
            <span className="rounded-full bg-black/65 px-3 py-1 text-xs text-white">
              {zh
                ? `${ORDER_HINT[points.length]}（${points.length}/4）`
                : `${ORDER_HINT[points.length]} (${points.length}/4)`}
            </span>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">
          {zh
            ? "顺序：左上 → 右上 → 右下 → 左下"
            : "Order: top-left → top-right → bottom-right → bottom-left"}
        </span>
        {points.length === 4 ? (
          <span className="text-muted-foreground">
            {zh ? "· 可拖动圆点微调" : "· drag a dot to fine-tune"}
          </span>
        ) : null}
        <div className="ml-auto flex gap-1.5">
          <button
            type="button"
            onClick={undo}
            disabled={points.length === 0}
            className="rounded-md border px-2.5 py-1 text-xs transition-colors hover:bg-muted disabled:opacity-40"
          >
            {zh ? "撤销" : "Undo"}
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={points.length === 0}
            className="rounded-md border px-2.5 py-1 text-xs transition-colors hover:bg-muted disabled:opacity-40"
          >
            {zh ? "重来" : "Reset"}
          </button>
        </div>
      </div>

      {points.length === 4 ? (
        <p className="text-xs text-muted-foreground">
          {zh
            ? `四角：${points
                .map((p, i) => `${ORDER_LABEL[i]}(${p.x},${p.y})`)
                .join(" · ")}`
            : points.map((p, i) => `${ORDER_LABEL[i]}(${p.x},${p.y})`).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}