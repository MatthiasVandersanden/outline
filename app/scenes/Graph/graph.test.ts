import { colorPalette } from "@shared/constants";
import type { GraphNode } from "@shared/types";
import { GraphEdgeType } from "@shared/types";
import { defaultForces } from "@shared/utils/forceLayout";
import {
  centerNode,
  defaultGraphSettings,
  forcesOf,
  labelOpacity,
  maxZoom,
  neighborsOf,
  nodeRadius,
  sanitizeGraphSettings,
  sectionColors,
  sectionLegend,
  visibleGraph,
  zoomAt,
} from "./graph";

const node = (
  id: string,
  parentDocumentId: string | null = null,
  collectionId = "c1"
): GraphNode => ({
  id,
  title: id,
  url: `/doc/title-of-${id}-url${id}`,
  icon: null,
  color: null,
  collectionId,
  parentDocumentId,
});

describe("neighborsOf", () => {
  it("connects both ends of every edge", () => {
    const map = neighborsOf([
      { source: "a", target: "b", type: GraphEdgeType.Link },
      { source: "c", target: "a", type: GraphEdgeType.Parent },
      { source: "a", target: "b", type: GraphEdgeType.Relation },
    ]);

    expect([...(map.get("a") ?? [])].sort()).toEqual(["b", "c"]);
    expect([...(map.get("b") ?? [])]).toEqual(["a"]);
    expect(map.get("d")).toBeUndefined();
  });
});

describe("sectionColors", () => {
  it("gives nested documents the color of their top-level document", () => {
    const colors = sectionColors([
      node("a"),
      node("b", "a"),
      node("c", "b"),
      node("d"),
    ]);

    expect(colors.get("a")).toBe(colorPalette[0]);
    expect(colors.get("c")).toBe(colorPalette[0]);
    expect(colors.get("d")).toBe(colorPalette[1]);
  });

  it("gives no colors to a graph of several collections", () => {
    expect(sectionColors([node("a"), node("b", null, "c2")]).size).toBe(0);
  });

  it("ends for documents that are nested in a circle", () => {
    expect(sectionColors([node("a", "b"), node("b", "a")]).size).toBe(2);
  });
});

describe("sectionLegend", () => {
  it("lists the top-level documents with their colors", () => {
    const nodes = [node("a"), node("b", "a"), node("d"), node("e", "gone")];
    const legend = sectionLegend(nodes, sectionColors(nodes));

    expect(legend).toEqual([
      { id: "a", color: colorPalette[0] },
      { id: "d", color: colorPalette[1] },
      { id: "e", color: colorPalette[2] },
    ]);
    expect(sectionLegend(nodes, new Map())).toEqual([]);
  });
});

describe("nodeRadius", () => {
  it("grows with the connections up to a limit and with the setting", () => {
    expect(nodeRadius(0)).toBe(3);
    expect(nodeRadius(4)).toBeCloseTo(5.6);
    expect(nodeRadius(10000)).toBe(12);
    expect(nodeRadius(0, 1)).toBe(4.5);
    expect(nodeRadius(0, 0)).toBe(1.5);
  });
});

describe("labelOpacity", () => {
  it("fades titles in while zooming in", () => {
    expect(labelOpacity(0.1, 0, 0.5)).toBe(0);
    expect(labelOpacity(10, 0, 0.5)).toBe(1);

    const steps = [0.9, 1.1, 1.3, 1.5].map((zoom) =>
      labelOpacity(zoom, 0, 0.5)
    );
    expect(steps[0]).toBe(0);
    expect(steps[1]).toBeGreaterThan(0);
    expect(steps[2]).toBeGreaterThan(steps[1]);
    expect(steps[2]).toBeLessThan(1);
  });

  it("shows titles of well-connected documents first, and later if set so", () => {
    expect(labelOpacity(1, 36, 0.5)).toBe(1);
    expect(labelOpacity(1, 0, 0.5)).toBeLessThan(labelOpacity(1, 9, 0.5));
    expect(labelOpacity(1, 4, 1)).toBeLessThan(labelOpacity(1, 4, 0));
  });
});

describe("zoomAt", () => {
  it("keeps the point under the pointer in place", () => {
    const view = { x: 40, y: -20, k: 1.5 };
    const next = zoomAt(view, 300, 200, 2);
    const before = { x: (300 - view.x) / view.k, y: (200 - view.y) / view.k };

    expect(next.k).toBe(3);
    expect((300 - next.x) / next.k).toBeCloseTo(before.x);
    expect((200 - next.y) / next.k).toBeCloseTo(before.y);
  });

  it("stays within the limits of the zoom", () => {
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 1000).k).toBe(maxZoom);
  });
});

describe("sanitizeGraphSettings", () => {
  it("gives defaults for what is missing or wrong", () => {
    expect(sanitizeGraphSettings(null)).toEqual(defaultGraphSettings);
    expect(sanitizeGraphSettings("x")).toEqual(defaultGraphSettings);
    expect(
      sanitizeGraphSettings({
        showOrphans: false,
        showLinks: "no",
        nodeSize: 7,
        textFade: Number.NaN,
        repelForce: 0.25,
        unknown: 1,
      })
    ).toEqual({
      ...defaultGraphSettings,
      showOrphans: false,
      nodeSize: 1,
      repelForce: 0.25,
    });
  });
});

describe("forcesOf", () => {
  it("gives the default forces for the default settings", () => {
    const forces = forcesOf(defaultGraphSettings);

    expect(forces.center).toBeCloseTo(defaultForces.center);
    expect(forces.repel).toBeCloseTo(defaultForces.repel);
    expect(forces.link).toBeCloseTo(defaultForces.link);
    expect(forces.distance).toBeCloseTo(defaultForces.distance);
  });

  it("gets stronger with the sliders", () => {
    const weak = forcesOf({ ...defaultGraphSettings, repelForce: 0 });
    const strong = forcesOf({ ...defaultGraphSettings, repelForce: 1 });

    expect(weak.repel).toBeLessThan(defaultForces.repel);
    expect(strong.repel).toBeGreaterThan(defaultForces.repel);
  });
});

describe("visibleGraph", () => {
  const nodes = [node("a"), node("b"), node("c"), node("d")];
  const edges = [
    { source: "a", target: "b", type: GraphEdgeType.Link },
    { source: "c", target: "a", type: GraphEdgeType.Parent },
    { source: "a", target: "gone", type: GraphEdgeType.Link },
    { source: "d", target: "d", type: GraphEdgeType.Relation },
  ];

  it("leaves out connections without both ends", () => {
    const graph = visibleGraph(nodes, edges, defaultGraphSettings);

    expect(graph.nodes).toHaveLength(4);
    expect(graph.edges).toEqual(edges.slice(0, 2));
  });

  it("leaves out hidden kinds and documents without a connection", () => {
    const graph = visibleGraph(
      nodes,
      edges,
      { ...defaultGraphSettings, showNesting: false, showOrphans: false },
      "d"
    );

    expect(graph.edges).toEqual(edges.slice(0, 1));
    expect(graph.nodes.map((item) => item.id)).toEqual(["a", "b", "d"]);
  });
});

describe("centerNode", () => {
  const nodes = [node("1"), node("21")];

  it("finds a document by its id, its path or the id in its path", () => {
    expect(centerNode(nodes, "21")?.id).toBe("21");
    expect(centerNode(nodes, "url1")?.id).toBe("1");
    expect(centerNode(nodes, "title-of-21-url21")?.id).toBe("21");
  });

  it("does not match the end of a longer id", () => {
    expect(centerNode(nodes, "rl1")).toBeUndefined();
    expect(centerNode(nodes, "l21")).toBeUndefined();
  });
});
