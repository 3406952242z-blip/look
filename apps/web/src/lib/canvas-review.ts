/**
 * Canvas design review — local rules, no model calls.
 *
 * The point is the boring, expensive-to-spot stuff that a designer only notices
 * after export: text too small to read on a phone, grey-on-grey contrast, elements
 * running into the edge of the artwork, a text block sitting underneath a filled
 * shape, and "almost aligned" edges that make a layout look hand-placed.
 *
 * Everything here is deterministic, so it costs nothing to run on every edit and it
 * says the same thing twice. Judgement (is this composition any good) is left to
 * the user; these checks only flag what is objectively wrong or risky.
 */

export type ReviewSeverity = "error" | "warn" | "info";

/**
 * A fix is data, not prose: the panel can apply it without asking a model, and it is
 * reversible because it only touches the elements it names.
 */
export type ReviewFix =
  | { kind: "fontSize"; elementIds: string[]; value: number }
  | { kind: "textColor"; elementIds: string[]; color: string }
  | { kind: "alignLeft"; elementIds: string[]; value: number }
  | {
      kind: "nudgeInside";
      elementIds: string[];
      margin: number;
      board: { left: number; top: number; right: number; bottom: number };
    }
  | { kind: "delete"; elementIds: string[] };

export type ReviewIssue = {
  id: string;
  severity: ReviewSeverity;
  title: string;
  detail: string;
  elementIds: string[];
  /** Present when the issue has a deterministic fix. */
  fix?: ReviewFix;
};

export type ReviewBrief = {
  requiredText?: string[] | undefined;
  forbiddenText?: string[] | undefined;
  brandColors?: string[] | undefined;
  targetSize?: string | undefined;
};

export type ReviewElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  fontSize?: number;
  text?: string;
  strokeColor?: string;
  backgroundColor?: string;
  opacity?: number;
  isDeleted?: boolean;
  containerId?: string | null;
  points?: readonly (readonly number[])[];
};

const MIN_TEXT_PX = 12;
const SAFE_MARGIN_PX = 24;
const NEAR_ALIGN_PX = 3;
const MIN_CONTRAST = 3;

function isVisible(element: ReviewElement): boolean {
  return (
    !element.isDeleted &&
    Number.isFinite(element.x) &&
    Number.isFinite(element.y)
  );
}

function bounds(element: ReviewElement): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const width = element.width ?? 0;
  const height = element.height ?? 0;
  return {
    left: element.x,
    top: element.y,
    right: element.x + width,
    bottom: element.y + height,
  };
}

function intersects(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

/** #rgb / #rrggbb / rgb(...) → linear-ish relative luminance (0..1). */
function luminance(color: string): number | null {
  const hex = color.trim().replace(/^#/u, "");
  let r: number;
  let g: number;
  let b: number;
  if (hex.length === 3) {
    r = Number.parseInt(`${hex[0]}${hex[0]}`, 16);
    g = Number.parseInt(`${hex[1]}${hex[1]}`, 16);
    b = Number.parseInt(`${hex[2]}${hex[2]}`, 16);
  } else if (hex.length === 6) {
    r = Number.parseInt(hex.slice(0, 2), 16);
    g = Number.parseInt(hex.slice(2, 4), 16);
    b = Number.parseInt(hex.slice(4, 6), 16);
  } else {
    return null;
  }
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground: string, background: string): number | null {
  const a = luminance(foreground);
  const b = luminance(background);
  if (a === null || b === null) return null;
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function isOpaqueFill(element: ReviewElement): boolean {
  const bg = (element.backgroundColor ?? "transparent").toLowerCase();
  if (bg === "transparent" || bg === "none" || bg === "") return false;
  return (element.opacity ?? 100) >= 40;
}

/**
 * The artboard, if the canvas has an explicit one: an Excalidraw frame, or the
 * largest filled rectangle/image once it plausibly covers the artwork area.
 */
function findArtboard(live: readonly ReviewElement[]): ReviewElement | null {
  const frame = live.find((element) => element.type === "frame");
  if (frame) return frame;

  const candidates = live.filter(
    (element) =>
      (element.type === "rectangle" || element.type === "image") &&
      (element.width ?? 0) * (element.height ?? 0) > 0,
  );
  if (candidates.length === 0) return null;

  const boxes = live.map(bounds);
  const contentArea =
    Math.max(...boxes.map((box) => box.right)) -
      Math.min(...boxes.map((box) => box.left)) ===
    0
      ? 0
      : (Math.max(...boxes.map((box) => box.right)) -
          Math.min(...boxes.map((box) => box.left))) *
        (Math.max(...boxes.map((box) => box.bottom)) -
          Math.min(...boxes.map((box) => box.top)));
  if (contentArea <= 0) return null;

  const largest = candidates.reduce((best, element) =>
    (element.width ?? 0) * (element.height ?? 0) >
    (best.width ?? 0) * (best.height ?? 0)
      ? element
      : best,
  );
  const largestArea = (largest.width ?? 0) * (largest.height ?? 0);
  // A shape has to dominate the artwork to be trusted as its artboard; otherwise it
  // is just a shape, and calling it a board turns every layout into a bleed warning.
  return largestArea >= contentArea * 0.6 ? largest : null;
}

export function reviewCanvas(
  elements: readonly ReviewElement[],
  canvasBackground = "#FFFFFF",
  brief?: ReviewBrief,
): ReviewIssue[] {
  const live = elements.filter(isVisible);
  const issues: ReviewIssue[] = [];
  const textElements = live.filter((element) => element.type === "text");

  // 1. Type that cannot be read at the size it was set.
  for (const element of textElements) {
    const size = element.fontSize ?? 20;
    if (size < MIN_TEXT_PX) {
      issues.push({
        id: `small-text-${element.id}`,
        severity: "error",
        title: `字号 ${Math.round(size)}px 过小`,
        detail: `「${(element.text ?? "").slice(0, 16) || "文字"}」小于 ${MIN_TEXT_PX}px，手机上几乎不可读。`,
        elementIds: [element.id],
        fix: {
          kind: "fontSize",
          elementIds: [element.id],
          value: MIN_TEXT_PX + 2,
        },
      });
    }
  }

  // 2. Text that dissolves into the background.
  for (const element of textElements) {
    const ratio = contrastRatio(
      element.strokeColor ?? "#1e1e1e",
      canvasBackground,
    );
    if (ratio !== null && ratio < MIN_CONTRAST) {
      issues.push({
        id: `contrast-${element.id}`,
        severity: "error",
        title: `文字对比度 ${ratio.toFixed(1)}:1 偏低`,
        detail: `「${(element.text ?? "").slice(0, 16) || "文字"}」与画布底色过于接近，建议加深文字或改底色。`,
        elementIds: [element.id],
        fix: {
          kind: "textColor",
          elementIds: [element.id],
          color:
            (contrastRatio("#1e1e1e", canvasBackground) ?? 0) >=
            (contrastRatio("#ffffff", canvasBackground) ?? 0)
              ? "#1e1e1e"
              : "#ffffff",
        },
      });
    }
  }

  // 3. Text hidden under a filled shape drawn on top of it.
  //
  // Excalidraw paints in array order, so only a later element can cover an earlier
  // one. Without that rule every text on a coloured background reads as "covered"
  // by the background itself.
  const paintOrder = new Map(live.map((element, index) => [element.id, index]));
  for (const text of textElements) {
    const textBounds = bounds(text);
    const textIndex = paintOrder.get(text.id) ?? 0;
    const covering = live.find(
      (element) =>
        element.id !== text.id &&
        element.type !== "text" &&
        element.type !== "arrow" &&
        element.type !== "line" &&
        isOpaqueFill(element) &&
        (paintOrder.get(element.id) ?? 0) > textIndex &&
        intersects(bounds(element), textBounds),
    );
    if (covering) {
      issues.push({
        id: `covered-${text.id}`,
        severity: "warn",
        title: "文字可能被图形盖住",
        detail: `「${(text.text ?? "").slice(0, 16) || "文字"}」与一个${covering.type === "image" ? "图片" : "色块"}重叠，导出后可能看不到。`,
        elementIds: [text.id, covering.id],
      });
    }
  }

  // 4. Content running into the edge of the artboard.
  //
  // Measuring against the bounding box of all elements would flag the outermost
  // element of every canvas by definition, so this only fires when there is a real
  // artboard: an Excalidraw frame, or a large filled shape acting as one.
  const artboard = findArtboard(live);
  if (artboard) {
    const board = bounds(artboard);
    const crowded = live
      .filter((element) => element.id !== artboard.id)
      .map((element) => ({ element, box: bounds(element) }))
      .filter(({ box }) => {
        const inside =
          box.left >= board.left - 1 &&
          box.right <= board.right + 1 &&
          box.top >= board.top - 1 &&
          box.bottom <= board.bottom + 1;
        if (!inside) return false;
        return (
          box.left - board.left < SAFE_MARGIN_PX ||
          box.top - board.top < SAFE_MARGIN_PX ||
          board.right - box.right < SAFE_MARGIN_PX ||
          board.bottom - box.bottom < SAFE_MARGIN_PX
        );
      })
      .map(({ element }) => element);

    if (crowded.length > 0) {
      issues.push({
        id: "bleed",
        severity: "warn",
        title: `${crowded.length} 个元素压到画板边缘`,
        detail: `画板内建议留 ${SAFE_MARGIN_PX}px 安全区，否则印刷裁切会切到内容。`,
        elementIds: crowded.slice(0, 12).map((element) => element.id),
        fix: {
          kind: "nudgeInside",
          elementIds: crowded.slice(0, 12).map((element) => element.id),
          margin: SAFE_MARGIN_PX,
          board,
        },
      });
    }
  }

  // 5. Empty text boxes render as nothing and are usually leftovers.
  const emptyText = textElements.filter(
    (element) => (element.text ?? "").trim() === "",
  );
  if (emptyText.length > 0) {
    issues.push({
      id: "empty-text",
      severity: "info",
      title: `${emptyText.length} 个空文本框`,
      detail: "空文本框不会显示任何内容，确认是占位还是残留。",
      elementIds: emptyText.map((element) => element.id),
      fix: {
        kind: "delete",
        elementIds: emptyText.map((element) => element.id),
      },
    });
  }

  // 6. Type scale: many near-identical sizes read as an accident, not a hierarchy.
  const sizes = [
    ...new Set(
      textElements.map((element) => Math.round(element.fontSize ?? 20)),
    ),
  ].sort((a, b) => b - a);
  if (sizes.length > 4) {
    issues.push({
      id: "type-scale",
      severity: "info",
      title: `字号层级有 ${sizes.length} 级`,
      detail: `用 3–4 级就够（如 ${sizes.slice(0, 3).join(" / ")}px），级数过多会让画面显得零碎。`,
      elementIds: [],
    });
  }

  // 7. "Almost aligned" edges look hand-placed even though they were snapped.
  const alignedGroups = new Map<string, ReviewElement[]>();
  for (const element of live) {
    const key = `${Math.round(element.x / 10)}`;
    const group = alignedGroups.get(key) ?? [];
    group.push(element);
    alignedGroups.set(key, group);
  }
  for (const group of alignedGroups.values()) {
    if (group.length < 2) continue;
    const lefts = group.map((element) => bounds(element).left);
    const spread = Math.max(...lefts) - Math.min(...lefts);
    if (spread > 0 && spread <= NEAR_ALIGN_PX) {
      issues.push({
        id: `near-align-${group[0]?.id ?? "group"}`,
        severity: "info",
        title: `左边缘差 ${spread.toFixed(1)}px`,
        detail: `${group.length} 个元素看起来应该对齐，但左边缘差了 ${spread.toFixed(1)}px。`,
        elementIds: group.map((element) => element.id),
      });
    }
  }

  // 8. Brief constraints — the half that physics cannot check.
  //
  // These come from the project requirements, not from the drawing: text that must be
  // present, text that must not be, and a palette to stay inside.
  if (brief) {
    const allText = textElements
      .map((element) => element.text ?? "")
      .join("\n");

    for (const required of brief.requiredText ?? []) {
      const needle = required.trim();
      if (needle === "") continue;
      if (!allText.includes(needle)) {
        issues.push({
          id: `brief-missing-${needle}`,
          severity: "error",
          title: `缺少必现文案「${needle}」`,
          detail: "项目要求里写明必须出现，现在画布上找不到。",
          elementIds: [],
        });
      }
    }

    for (const forbidden of brief.forbiddenText ?? []) {
      const needle = forbidden.trim();
      if (needle === "") continue;
      const hit = textElements.find((element) =>
        (element.text ?? "").includes(needle),
      );
      if (hit) {
        issues.push({
          id: `brief-forbidden-${needle}`,
          severity: "error",
          title: `出现禁用词「${needle}」`,
          detail: "项目要求里明确不能出现。",
          elementIds: [hit.id],
        });
      }
    }

    const brandColors = (brief.brandColors ?? []).map((hex) =>
      hex.toUpperCase(),
    );
    if (brandColors.length > 0) {
      const used = new Set(
        live
          .flatMap((element) => [element.strokeColor, element.backgroundColor])
          .filter((color): color is string => typeof color === "string")
          .map((color) => color.toUpperCase())
          .filter((color) => /^#[0-9A-F]{6}$/.test(color)),
      );
      const offBrief = [...used].filter(
        (color) => !brandColors.includes(color),
      );
      if (used.size > 0 && offBrief.length === used.size) {
        issues.push({
          id: "brief-palette",
          severity: "warn",
          title: "画面颜色都不在品牌色里",
          detail: `项目要求配色为 ${brandColors.join(" / ")}，当前用到 ${[...used].slice(0, 6).join(" / ")}。`,
          elementIds: [],
        });
      }
    }
  }

  const order: Record<ReviewSeverity, number> = { error: 0, warn: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function summarizeReview(issues: readonly ReviewIssue[]): string {
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warns = issues.filter((issue) => issue.severity === "warn").length;
  if (errors === 0 && warns === 0) return "没有发现硬伤";
  return `${errors} 个必须改 · ${warns} 个建议看`;
}
