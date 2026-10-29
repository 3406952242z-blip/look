export type LineageElement = {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  groupIds?: string[];
  customData?: {
    sourceElementIds?: unknown;
    loomic?: { parentElementIds?: unknown } & Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

export type LineageGraph = {
  elementsById: Map<string, LineageElement>;
  parentsById: Map<string, string[]>;
  childrenById: Map<string, string[]>;
};

function readParentIds(element: LineageElement): string[] {
  const loomicParents = element.customData?.loomic?.parentElementIds;
  const legacyParents = element.customData?.sourceElementIds;
  const raw = Array.isArray(loomicParents) ? loomicParents : legacyParents;
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw.filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
}

export function buildLineageGraph(
  elements: readonly LineageElement[],
): LineageGraph {
  const active = elements.filter((element) => !element.isDeleted);
  const elementsById = new Map(active.map((element) => [element.id, element]));
  const parentsById = new Map<string, string[]>();
  const childrenById = new Map<string, string[]>();
  for (const element of active) {
    const parents = readParentIds(element).filter((id) => id !== element.id);
    parentsById.set(element.id, parents);
    for (const parentId of parents) {
      if (!elementsById.has(parentId)) continue;
      const children = childrenById.get(parentId) ?? [];
      children.push(element.id);
      childrenById.set(parentId, children);
    }
  }
  return { elementsById, parentsById, childrenById };
}

export function calculateChildPlacement(
  parents: readonly LineageElement[],
  width: number,
  height: number,
  gap = 48,
): { x: number; y: number; width: number; height: number } {
  const parent = parents.reduce<LineageElement | undefined>(
    (widest, candidate) => {
      if (!widest) return candidate;
      return (candidate.x ?? 0) + (candidate.width ?? 0) >
        (widest.x ?? 0) + (widest.width ?? 0)
        ? candidate
        : widest;
    },
    undefined,
  );
  if (!parent) return { x: -width / 2, y: -height / 2, width, height };
  return {
    x: (parent.x ?? 0) + (parent.width ?? 0) + gap,
    y: (parent.y ?? 0) + ((parent.height ?? 0) - height) / 2,
    width,
    height,
  };
}

export function stackElements<T extends LineageElement>(
  elements: readonly T[],
  stackId: string,
): T[] {
  if (elements.length === 0) return [];
  const anchor = elements[0];
  if (!anchor) return [];
  return elements.map((element) => ({
    ...element,
    x: anchor.x,
    y: anchor.y,
    groupIds: [...new Set([...(element.groupIds ?? []), stackId])],
    customData: {
      ...(element.customData ?? {}),
      loomicStack: {
        id: stackId,
        originalX:
          typeof (
            element.customData?.loomicStack as
              | { originalX?: unknown }
              | undefined
          )?.originalX === "number"
            ? (element.customData?.loomicStack as { originalX: number })
                .originalX
            : (element.x ?? 0),
        originalY:
          typeof (
            element.customData?.loomicStack as
              | { originalY?: unknown }
              | undefined
          )?.originalY === "number"
            ? (element.customData?.loomicStack as { originalY: number })
                .originalY
            : (element.y ?? 0),
      },
    },
  }));
}

export function spreadElements<T extends LineageElement>(
  elements: readonly T[],
): T[] {
  return elements.map((element) => {
    const stack = element.customData?.loomicStack as
      | { originalX?: unknown; originalY?: unknown }
      | undefined;
    if (
      !stack ||
      typeof stack.originalX !== "number" ||
      typeof stack.originalY !== "number"
    )
      return element;
    return {
      ...element,
      x: stack.originalX,
      y: stack.originalY,
      groupIds: (element.groupIds ?? []).filter(
        (id) => id !== (element.customData?.loomicStack as { id?: string }).id,
      ),
      customData: (() => {
        const { loomicStack: _removed, ...rest } = element.customData ?? {};
        return rest;
      })(),
    };
  });
}

export function getLineageParentIds(element: LineageElement): string[] {
  return readParentIds(element);
}
