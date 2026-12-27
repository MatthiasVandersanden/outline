import { ForceLayout } from "./forceLayout";

const ids = ["a", "b", "c", "d", "e"];
const links = [
  { source: "a", target: "b" },
  { source: "b", target: "c" },
  { source: "d", target: "missing" },
];

function distance(layout: ForceLayout, from: string, to: string) {
  const a = layout.nodes.find((node) => node.id === from);
  const b = layout.nodes.find((node) => node.id === to);
  if (!a || !b) {
    throw new Error("Unknown node");
  }
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe("ForceLayout", () => {
  it("gives the same graph the same layout", () => {
    const first = new ForceLayout(ids, links);
    const second = new ForceLayout(ids, links);
    first.tick(1000);
    second.tick(1000);

    expect(first.nodes).toEqual(second.nodes);
  });

  it("comes to rest within a fixed number of steps", () => {
    const layout = new ForceLayout(ids, links);

    expect(layout.tick(1000)).toBe(false);
    expect(layout.isMoving).toBe(false);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });

  it("puts linked nodes closer together than unlinked ones", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);

    expect(distance(layout, "a", "b")).toBeLessThan(distance(layout, "a", "e"));
    expect(distance(layout, "a", "b")).toBeGreaterThan(10);
  });

  it("keeps apart nodes that start at the same place", () => {
    const layout = new ForceLayout(["a", "b"], []);
    layout.nodes[1].x = layout.nodes[0].x;
    layout.nodes[1].y = layout.nodes[0].y;
    layout.tick(1000);

    expect(distance(layout, "a", "b")).toBeGreaterThan(10);
  });

  it("does not move a pinned node", () => {
    const layout = new ForceLayout(ids, links);
    const node = layout.nodes[0];
    node.pinned = true;
    const { x, y } = node;
    layout.tick(50);

    expect(node.x).toBe(x);
    expect(node.y).toBe(y);
  });

  it("moves again after it is reheated", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);
    layout.reheat();

    expect(layout.isMoving).toBe(true);
  });

  it("is at rest without nodes", () => {
    const layout = new ForceLayout([], []);

    expect(layout.tick()).toBe(false);
    expect(layout.bounds()).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });
});
