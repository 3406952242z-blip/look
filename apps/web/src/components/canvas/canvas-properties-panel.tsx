"use client";

/**
 * 画布右侧属性面板。
 *
 * 之前选中任何东西都没有地方改它——只能拖、只能缩放，字号/颜色/对齐/层级全得
 * 回到左侧工具栏里猜。这个面板直接读 Excalidraw 的选中元素，改的就是元素字段，
 * 没有中间层、也没有「预览态」和「落库态」不一致的问题。
 *
 * 只做真正高频的四类：位置尺寸、颜色描边、文字排版、图层顺序。
 */

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  Copy,
  Lock,
  LockOpen,
  Trash2,
  X,
} from "lucide-react";
import { useMemo } from "react";

import { useLocale } from "@/lib/i18n";
import { randomId } from "@/lib/random-id";

type ExcalidrawLike = {
  getSceneElements: () => readonly any[];
  getAppState: () => any;
  updateScene: (scene: {
    elements: any[];
    appState?: Record<string, unknown>;
    captureUpdate?: string;
  }) => void;
};

interface Props {
  api: ExcalidrawLike;
  /** 场景版本号：每次 onChange 递增，用来触发重算选中元素。 */
  version: number;
  onClose?: () => void;
}

const STROKE_SWATCHES = [
  "#1e1e1e",
  "#6b7280",
  "#e03131",
  "#f08c00",
  "#2f9e44",
  "#1971c2",
  "#7048e8",
];
const FILL_SWATCHES = [
  "transparent",
  "#ffffff",
  "#fff3bf",
  "#ffe3e3",
  "#e7f5ff",
  "#ebfbee",
  "#f3f0ff",
];
const FONT_SIZES = [12, 16, 20, 28, 36, 48];
const STROKE_WIDTHS = [1, 2, 4];

function isText(el: any) {
  return el?.type === "text";
}
function isContainerShape(el: any) {
  return el?.type === "rectangle" || el?.type === "ellipse" || el?.type === "diamond";
}

export function CanvasPropertiesPanel({ api, version, onClose }: Props) {
  const { t } = useLocale();

  const selected = useMemo(() => {
    try {
      const app = api.getAppState();
      const ids = Object.keys(
        (app?.selectedElementIds ?? {}) as Record<string, boolean>,
      ).filter((id) => (app?.selectedElementIds as any)?.[id]);
      if (ids.length === 0) return [];
      const set = new Set(ids);
      return (api.getSceneElements() as any[]).filter(
        (el) => set.has(el.id) && !el.isDeleted,
      );
    } catch {
      return [];
    }
    // version 是唯一的依赖：选中变化一定会推高它
  }, [api, version]);

  if (selected.length === 0) return null;

  const first = selected[0];
  const allIds = selected.map((el) => el.id);

  /** 改选中元素（批量）的字段。 */
  const patch = (updates: Record<string, unknown>, targetIds = allIds) => {
    const set = new Set(targetIds);
    try {
      api.updateScene({
        elements: (api.getSceneElements() as any[]).map((el) =>
          set.has(el.id)
            ? {
                ...el,
                ...updates,
                version: (el.version ?? 1) + 1,
                versionNonce: Math.floor(Math.random() * 2_000_000_000),
                updated: Date.now(),
              }
            : el,
        ),
        captureUpdate: "IMMEDIATELY",
      });
    } catch {
      /* 画布已卸载 */
    }
  };

  /** 图层顺序：EXCALIDRAW 里数组越靠后越在上层。 */
  const move = (dir: "front" | "back" | "forward" | "backward") => {
    try {
      const elements = [...(api.getSceneElements() as any[])];
      const set = new Set(allIds);
      const picked = elements.filter((el) => set.has(el.id));
      const rest = elements.filter((el) => !set.has(el.id));
      let next: any[];
      if (dir === "front") next = [...rest, ...picked];
      else if (dir === "back") next = [...picked, ...rest];
      else {
        next = [...elements];
        const step = dir === "forward" ? 1 : -1;
        // forward 从后往前扫，backward 从前往后扫，避免同一批元素互相顶掉位置
        const order =
          step === 1 ? [...Array(next.length).keys()].reverse() : [...Array(next.length).keys()];
        for (const i of order) {
          const el = next[i];
          if (!set.has(el?.id)) continue;
          const j = i + step;
          if (j < 0 || j >= next.length) continue;
          if (set.has(next[j]?.id)) continue;
          [next[i], next[j]] = [next[j], next[i]];
        }
      }
      api.updateScene({ elements: next, captureUpdate: "IMMEDIATELY" });
    } catch {
      /* ignore */
    }
  };

  const duplicate = () => {
    try {
      const clones = selected.map((el) => {
        const id = randomId();
        return {
          ...el,
          id,
          x: (el.x ?? 0) + 24,
          y: (el.y ?? 0) + 24,
          version: 1,
          versionNonce: Math.floor(Math.random() * 2_000_000_000),
          updated: Date.now(),
          groupIds: [],
          boundElements: null,
        };
      });
      api.updateScene({
        elements: [...(api.getSceneElements() as any[]), ...clones],
        appState: {
          selectedElementIds: Object.fromEntries(
            clones.map((c) => [c.id, true]),
          ),
        },
        captureUpdate: "IMMEDIATELY",
      });
    } catch {
      /* ignore */
    }
  };

  const remove = () => {
    patch({ isDeleted: true });
  };

  const numValue = (v: unknown) => (typeof v === "number" ? Math.round(v) : 0);

  return (
    <div className="absolute right-3 top-14 z-30 flex max-h-[calc(100%-76px)] w-60 flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-card/95 p-3 text-[12px] shadow-card backdrop-blur">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-foreground">
          {t("属性")}
          <span className="ml-1 text-muted-foreground">
            {selected.length > 1 ? `· ${selected.length}` : ""}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={t("关闭")}
            onClick={() => {
              // 关闭 = 取消选中：面板跟着选中走，不需要额外记一个隐藏状态
              try {
                api.updateScene({ elements: api.getSceneElements() as any[], appState: { selectedElementIds: {} } });
              } catch {
                /* ignore */
              }
              onClose?.();
            }}
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* 位置尺寸 */}
      <div className="grid grid-cols-2 gap-1.5">
        {(["x", "y", "width", "height"] as const).map((field) => (
          <label key={field} className="flex flex-col gap-0.5">
            <span className="text-[11px] text-muted-foreground">
              {field === "width" ? t("宽") : field === "height" ? t("高") : field.toUpperCase()}
            </span>
            <input
              type="number"
              value={numValue(first[field])}
              onChange={(e) => {
                const value = Number(e.target.value);
                if (Number.isFinite(value)) patch({ [field]: value }, [first.id]);
              }}
              className="w-full rounded-md border border-border bg-background px-2 py-1 text-[12px] outline-none focus:ring-1 focus:ring-ring"
            />
          </label>
        ))}
      </div>

      {/* 文字排版 */}
      {selected.some(isText) && (
        <div className="flex flex-col gap-2 border-t border-border pt-2.5">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("文字")}
          </span>
          <div className="flex flex-wrap gap-1">
            {FONT_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => patch({ fontSize: size })}
                className={`rounded-md border px-1.5 py-0.5 text-[11px] transition-colors ${
                  first.fontSize === size
                    ? "border-foreground/40 bg-foreground/10 text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {size}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {(
              [
                ["left", AlignLeft],
                ["center", AlignCenter],
                ["right", AlignRight],
              ] as const
            ).map(([align, Icon]) => (
              <button
                key={align}
                type="button"
                onClick={() => patch({ textAlign: align })}
                title={align}
                className={`grid size-7 place-items-center rounded-md border transition-colors ${
                  (first.textAlign ?? "left") === align
                    ? "border-foreground/40 bg-foreground/10 text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
              </button>
            ))}
            <div className="ml-auto flex gap-1">
              {[
                [2, t("无衬线")],
                [1, t("手写")],
              ].map(([family, label]) => (
                <button
                  key={String(family)}
                  type="button"
                  onClick={() => patch({ fontFamily: family })}
                  className={`rounded-md border px-1.5 py-0.5 text-[11px] transition-colors ${
                    (first.fontFamily ?? 1) === family
                      ? "border-foreground/40 bg-foreground/10 text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 颜色 */}
      <div className="flex flex-col gap-2 border-t border-border pt-2.5">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t("描边")}
        </span>
        <div className="flex flex-wrap gap-1">
          {STROKE_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              title={color}
              onClick={() => patch({ strokeColor: color })}
              style={{ backgroundColor: color }}
              className={`size-5 rounded-md border transition-transform hover:scale-110 ${
                first.strokeColor === color
                  ? "border-foreground ring-1 ring-foreground/30"
                  : "border-border"
              }`}
            />
          ))}
        </div>
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t("填充")}
        </span>
        <div className="flex flex-wrap gap-1">
          {FILL_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              title={color === "transparent" ? t("无") : color}
              onClick={() =>
                patch(
                  color === "transparent"
                    ? { backgroundColor: "transparent" }
                    : { backgroundColor: color, fillStyle: "solid" },
                )
              }
              style={
                color === "transparent"
                  ? {
                      backgroundImage:
                        "linear-gradient(45deg, #d1d5db 25%, transparent 25%, transparent 75%, #d1d5db 75%), linear-gradient(45deg, #d1d5db 25%, #fff 25%, #fff 75%, #d1d5db 75%)",
                      backgroundSize: "8px 8px",
                      backgroundPosition: "0 0, 4px 4px",
                    }
                  : { backgroundColor: color }
              }
              className={`size-5 rounded-md border transition-transform hover:scale-110 ${
                (first.backgroundColor ?? "transparent") === color
                  ? "border-foreground ring-1 ring-foreground/30"
                  : "border-border"
              }`}
            />
          ))}
        </div>
        <div className="flex items-center gap-1">
          {STROKE_WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => patch({ strokeWidth: w })}
              className={`flex-1 rounded-md border py-0.5 text-[11px] transition-colors ${
                first.strokeWidth === w
                  ? "border-foreground/40 bg-foreground/10 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {w}px
            </button>
          ))}
        </div>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={first.opacity ?? 100}
          onChange={(e) => patch({ opacity: Number(e.target.value) })}
          className="w-full accent-foreground"
        />
        <span className="text-[11px] text-muted-foreground">
          {t("不透明度")} {Math.round(first.opacity ?? 100)}%
        </span>
        {selected.some(isContainerShape) && (
          <button
            type="button"
            onClick={() =>
              patch({
                roundness: first.roundness ? null : { type: 3 },
              })
            }
            className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
              first.roundness
                ? "border-foreground/40 bg-foreground/10 text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("圆角")}
          </button>
        )}
      </div>

      {/* 图层 + 操作 */}
      <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t("图层")}
        </span>
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              ["front", ChevronsUp, t("置顶")],
              ["forward", ArrowUp, t("上移")],
              ["backward", ArrowDown, t("下移")],
              ["back", ChevronsDown, t("置底")],
            ] as const
          ).map(([dir, Icon, label]) => (
            <button
              key={dir}
              type="button"
              title={label}
              onClick={() => move(dir)}
              className="grid h-7 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Icon className="size-3.5" />
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            title={t("复制")}
            onClick={duplicate}
            className="grid h-7 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Copy className="size-3.5" />
          </button>
          <button
            type="button"
            title={first.locked ? t("解锁") : t("锁定")}
            onClick={() => patch({ locked: !first.locked })}
            className="grid h-7 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {first.locked ? (
              <Lock className="size-3.5" />
            ) : (
              <LockOpen className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            title={t("删除")}
            onClick={remove}
            className="grid h-7 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}