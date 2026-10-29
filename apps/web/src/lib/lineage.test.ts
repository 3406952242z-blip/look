import { describe, expect, it } from "vitest";
import type { LineageElement } from "./lineage";
import {
  buildLineageGraph,
  calculateChildPlacement,
  spreadElements,
  stackElements,
} from "./lineage";

type E = LineageElement;

const image = (
  id: string,
  x: number,
  y: number,
  parentElementIds?: string[],
): E => ({
  id,
  type: "image",
  x,
  y,
  width: 100,
  height: 80,
  customData: {
    source: "generated",
    ...(parentElementIds ? { sourceElementIds: parentElementIds } : {}),
    ...(parentElementIds
      ? { loomic: { parentElementIds, model: "model/a", prompt: `p-${id}` } }
      : {}),
  },
});

describe("lineage graph", () => {
  it("normalizes loomic parents and exposes both directions", () => {
    const graph = buildLineageGraph([
      image("parent", 0, 0),
      image("child", 148, 0, ["parent"]),
    ]);
    expect(graph.parentsById.get("child")).toEqual(["parent"]);
    expect(graph.childrenById.get("parent")).toEqual(["child"]);
  });

  it("keeps external reference IDs visible even when they are not canvas nodes", () => {
    const graph = buildLineageGraph([
      image("child", 148, 0, ["uploaded-asset"]),
    ]);
    expect(graph.parentsById.get("child")).toEqual(["uploaded-asset"]);
    expect(graph.childrenById.has("uploaded-asset")).toBe(false);
  });

  it("places a child to the right of its widest parent", () => {
    expect(calculateChildPlacement([image("p", 10, 20)], 200, 100)).toEqual({
      x: 158,
      y: 10,
      width: 200,
      height: 100,
    });
  });
});

describe("stack/spread layout", () => {
  it("stacks without deleting and spread restores original coordinates", () => {
    const elements = [image("a", 10, 20), image("b", 300, 400)];
    const stacked = stackElements(elements, "stack-1");
    expect(stacked).toHaveLength(2);
    expect(stacked.map((e) => [e.x, e.y])).toEqual([
      [10, 20],
      [10, 20],
    ]);
    expect(stacked.every((e) => e.groupIds?.includes("stack-1"))).toBe(true);
    expect(spreadElements(stacked).map((e) => [e.x, e.y])).toEqual([
      [10, 20],
      [300, 400],
    ]);
  });
});
