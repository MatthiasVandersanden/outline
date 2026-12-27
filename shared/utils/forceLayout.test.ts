import {
  ForceLayout,
  defaultForces,
  exactRepulsionLimit,
  repulsion,
} from "./forceLayout";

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

  it("keeps the positions when the links are replaced", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);
    const before = layout.nodes.map((node) => ({ x: node.x, y: node.y }));
    layout.setLinks([]);

    expect(layout.nodes.map((node) => ({ x: node.x, y: node.y }))).toEqual(
      before
    );
    expect(layout.isMoving).toBe(false);
  });

  it("lays out by the links that replace the first ones", () => {
    const layout = new ForceLayout(
      ["a", "b", "c"],
      [{ source: "a", target: "b" }]
    );
    layout.setLinks([{ source: "a", target: "c" }]);
    layout.tick(1000);

    expect(distance(layout, "a", "c")).toBeLessThan(distance(layout, "a", "b"));
  });

  it("finds a node by its id", () => {
    const layout = new ForceLayout(ids, links);

    expect(layout.node(ids[1])).toBe(layout.nodes[1]);
    expect(layout.node("unknown")).toBeUndefined();
  });

  it("pins, moves and unpins a node", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);
    const node = layout.nodes[0];
    const { x, y } = node;

    layout.pin(node.id);
    layout.move(node.id, 30, -20);
    expect(layout.isMoving).toBe(true);
    layout.tick(50);
    expect(node.x).toBe(x + 30);
    expect(node.y).toBe(y - 20);

    layout.unpin(node.id);
    expect(node.pinned).toBe(false);
  });

  it("ignores a node that it does not have", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);
    layout.pin("unknown");
    layout.move("unknown", 10, 10);
    layout.unpin("unknown");

    expect(layout.isMoving).toBe(false);
  });

  it("changes the forces while it runs", () => {
    const layout = new ForceLayout(["a", "b"], [{ source: "a", target: "b" }]);
    layout.tick(1000);
    const before = distance(layout, "a", "b");

    layout.setForces({ distance: defaultForces.distance * 3, repel: -1 });
    expect(layout.isMoving).toBe(true);
    layout.tick(1000);

    expect(distance(layout, "a", "b")).toBeGreaterThan(before * 1.5);
  });

  it("keeps the positions of the nodes that stay when they are replaced", () => {
    const layout = new ForceLayout(ids, links);
    layout.tick(1000);
    layout.pin("a");
    const a = { ...layout.nodes[0] };
    const c = { ...layout.nodes[2] };
    layout.setNodes(["c", "z", "a"]);

    expect(layout.nodes.map((node) => node.id)).toEqual(["c", "z", "a"]);
    expect(layout.node("a")).toEqual(a);
    expect(layout.node("c")).toEqual(c);
    expect(layout.node("b")).toBeUndefined();
    expect(layout.degreeOf).toEqual([0, 0, 0]);

    layout.setLinks([{ source: "z", target: "a" }]);
    layout.reheat();
    layout.tick(1000);
    expect(layout.node("a")).toMatchObject({ x: a.x, y: a.y });
    expect(layout.degreeOf).toEqual([0, 1, 1]);
  });

  it("scales the positions around the middle", () => {
    const layout = new ForceLayout(ids, links);
    const { x, y } = layout.nodes[3];
    layout.scale(0.5);
    layout.scale(0);
    layout.scale(Number.NaN);

    expect(layout.nodes[3].x).toBeCloseTo(x / 2);
    expect(layout.nodes[3].y).toBeCloseTo(y / 2);
  });

  it("counts the connections of each node", () => {
    expect(new ForceLayout(ids, links).degreeOf).toEqual([1, 2, 1, 0, 0]);
  });

  it("comes to rest when the push is approximated", () => {
    const count = exactRepulsionLimit + 100;
    const many = Array.from({ length: count }, (_, index) => `n${index}`);
    const chain = many.slice(1).map((id, index) => ({
      source: many[Math.floor(index / 3)],
      target: id,
    }));
    const layout = new ForceLayout(many, chain);

    expect(layout.tick(2000)).toBe(false);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }

    const bounds = layout.bounds();
    expect(bounds.maxX - bounds.minX).toBeGreaterThan(200);
    expect(bounds.maxX - bounds.minX).toBeLessThan(20000);
  });
});

describe("repulsion", () => {
  // A fixed scatter of points, some of them close together.
  const points = Array.from({ length: 200 }, (_, index) => ({
    x: Math.sin(index * 12.9898) * 400 + (index % 7) * 3,
    y: Math.cos(index * 78.233) * 400 - (index % 5) * 2,
  }));

  it("pushes two points apart along the line between them", () => {
    const pushes = repulsion(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      100
    );

    expect(pushes[0]).toBe(-1);
    expect(pushes[2]).toBe(1);
    expect(Math.abs(pushes[1]) + Math.abs(pushes[3])).toBe(0);
  });

  it("stays close to the exact push when it is approximated", () => {
    const exact = repulsion(points, 6000);
    const approximate = repulsion(points, 6000, 0.9);
    let error = 0;
    let total = 0;

    for (let index = 0; index < exact.length; index++) {
      error += Math.abs(exact[index] - approximate[index]);
      total += Math.abs(exact[index]);
    }

    expect(error / total).toBeLessThan(0.1);
  });

  it("is exact when groups never push as one", () => {
    const exact = repulsion(points, 6000);
    const approximate = repulsion(points, 6000, 1e-9);

    for (let index = 0; index < exact.length; index++) {
      expect(approximate[index]).toBeCloseTo(exact[index], 6);
    }
  });

  it("pushes apart points at the same place, also when approximated", () => {
    const same = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 300, y: 5 },
    ];

    const exact = repulsion(same, 100);
    const approximate = repulsion(same, 100, 0.9);

    for (let index = 0; index < exact.length; index++) {
      expect(approximate[index]).toBeCloseTo(exact[index], 6);
    }
    expect(repulsion(same, 100).every(Number.isFinite)).toBe(true);
  });

  it("writes into the array that it is given", () => {
    const out = new Float64Array(4).fill(9);

    expect(repulsion([{ x: 0, y: 0 }], 100, 0, out.subarray(0, 2))[0]).toBe(0);
    expect(repulsion([], 100, 0.9).length).toBe(0);
  });
});
