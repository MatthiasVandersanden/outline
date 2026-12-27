import { colorPalette } from "@shared/constants";
import type { GraphEdge, GraphNode } from "@shared/types";
import { GraphEdgeType } from "@shared/types";
import type { ForceSettings } from "@shared/utils/forceLayout";

/** The key that the settings of the graph are kept under in the browser. */
export const graphSettingsKey = "graph-settings";

/** What the user chose for how the graph looks and moves. */
export interface GraphSettings {
  /** Whether links in the text are shown. */
  showLinks: boolean;
  /** Whether nesting is shown. */
  showNesting: boolean;
  /** Whether relations are shown. */
  showRelations: boolean;
  /** Whether documents without a connection are shown. */
  showOrphans: boolean;
  /** Whether lines end in an arrow at the document they point to. */
  showArrows: boolean;
  /** Whether the box that explains the colors is open. */
  showLegend: boolean;
  /** The size of the dots, from 0 to 1. */
  nodeSize: number;
  /** The thickness of the lines, from 0 to 1. */
  linkThickness: number;
  /** How far to zoom in before titles show, from 0 (soon) to 1 (late). */
  textFade: number;
  /** The pull to the middle, from 0 to 1. */
  centerForce: number;
  /** The push between documents, from 0 to 1. */
  repelForce: number;
  /** The pull of a connection, from 0 to 1. */
  linkForce: number;
  /** The length of a connection, from 0 to 1. */
  linkDistance: number;
}

/** The settings of a user who has not changed any. */
export const defaultGraphSettings: GraphSettings = {
  showLinks: true,
  showNesting: true,
  showRelations: true,
  showOrphans: true,
  showArrows: false,
  showLegend: true,
  nodeSize: 0.5,
  linkThickness: 0.5,
  textFade: 0.5,
  centerForce: 0.5,
  repelForce: 0.5,
  linkForce: 0.5,
  linkDistance: 0.5,
};

/**
 * Make settings that were read from the browser safe to use: values that are
 * missing or of the wrong kind get their default, numbers are kept in range.
 *
 * @param stored what was read.
 * @returns complete settings.
 */
export function sanitizeGraphSettings(stored: unknown): GraphSettings {
  const settings: GraphSettings = { ...defaultGraphSettings };

  if (typeof stored !== "object" || stored === null) {
    return settings;
  }
  const entries = new Map(Object.entries(stored));

  for (const key of toggleKeys) {
    const value = entries.get(key);

    if (typeof value === "boolean") {
      settings[key] = value;
    }
  }

  for (const key of sliderKeys) {
    const value = entries.get(key);

    if (typeof value === "number" && Number.isFinite(value)) {
      settings[key] = Math.min(Math.max(value, 0), 1);
    }
  }
  return settings;
}

/**
 * The strengths of the forces for the settings of a user. The middle of each
 * slider gives the default strength, its ends a fraction and a multiple.
 *
 * @param settings the settings.
 * @returns the strengths for the layout.
 */
export function forcesOf(
  settings: Pick<
    GraphSettings,
    "centerForce" | "repelForce" | "linkForce" | "linkDistance"
  >
): ForceSettings {
  return {
    center: 0.012 * Math.pow(6, settings.centerForce * 2 - 1),
    repel: 6000 * Math.pow(5, settings.repelForce * 2 - 1),
    link: 0.08 * Math.pow(4, settings.linkForce * 2 - 1),
    distance: 110 * Math.pow(3, settings.linkDistance * 2 - 1),
  };
}

/** The documents and connections of a graph that are drawn. */
export interface VisibleGraph {
  /** The documents. */
  nodes: GraphNode[];
  /** The connections, each between two of the documents. */
  edges: GraphEdge[];
}

/**
 * Leave out what the settings hide: kinds of connection, and documents that
 * then have no connection.
 *
 * @param nodes the documents of the graph.
 * @param edges the connections of the graph.
 * @param settings the settings.
 * @param keepId the id of a document that always shows, if any.
 * @returns the documents and connections to draw.
 */
export function visibleGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  settings: GraphSettings,
  keepId?: string
): VisibleGraph {
  const shown: Record<GraphEdgeType, boolean> = {
    [GraphEdgeType.Link]: settings.showLinks,
    [GraphEdgeType.Parent]: settings.showNesting,
    [GraphEdgeType.Relation]: settings.showRelations,
  };
  const ids = new Set(nodes.map((node) => node.id));
  const visible = edges.filter(
    (edge) =>
      shown[edge.type] &&
      edge.source !== edge.target &&
      ids.has(edge.source) &&
      ids.has(edge.target)
  );

  if (settings.showOrphans) {
    return { nodes, edges: visible };
  }
  const connected = new Set<string>();

  for (const edge of visible) {
    connected.add(edge.source);
    connected.add(edge.target);
  }
  return {
    nodes: nodes.filter((node) => connected.has(node.id) || node.id === keepId),
    edges: visible,
  };
}

/** How the graph is moved and scaled inside its frame. */
export interface GraphView {
  /** The horizontal offset in pixels. */
  x: number;
  /** The vertical offset in pixels. */
  y: number;
  /** The scale. */
  k: number;
}

/** The smallest and the largest zoom. */
export const minZoom = 0.05;
export const maxZoom = 6;

/**
 * Zoom so that the point of the graph under a point of the frame stays there.
 *
 * @param view the view to zoom.
 * @param x the horizontal position in the frame, in pixels.
 * @param y the vertical position in the frame, in pixels.
 * @param factor what the scale is multiplied by.
 * @returns the new view.
 */
export function zoomAt(
  view: GraphView,
  x: number,
  y: number,
  factor: number
): GraphView {
  const k = Math.min(Math.max(view.k * factor, minZoom), maxZoom);
  const ratio = k / view.k;

  return { x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio, k };
}

/**
 * How visible the title of a document is. Titles fade in while zooming in,
 * those of well-connected documents first.
 *
 * @param zoom the scale of the graph.
 * @param degree the number of connections of the document.
 * @param textFade the setting, from 0 (titles show soon) to 1 (late).
 * @returns the opacity from 0 to 1.
 */
export function labelOpacity(
  zoom: number,
  degree: number,
  textFade: number
): number {
  // The zoom at which a document without connections shows its title fully.
  const full = 1.2 * Math.pow(4, textFade);
  const reach = zoom * (1 + Math.sqrt(degree) / 3);
  const start = full * 0.6;

  return Math.min(Math.max((reach - start) / (full - start), 0), 1);
}

/** One line of the box that explains the colors. */
export interface LegendEntry {
  /** The id of the document or collection that the color stands for. */
  id: string;
  /** The color. */
  color: string;
}

/**
 * The documents that each document is connected to.
 *
 * @param edges the connections of the graph.
 * @returns the ids of the connected documents, by the id of a document.
 */
export function neighborsOf(edges: GraphEdge[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const set = map.get(from) ?? new Set<string>();
    set.add(to);
    map.set(from, set);
  };

  for (const edge of edges) {
    add(edge.source, edge.target);
    add(edge.target, edge.source);
  }
  return map;
}

/**
 * The colors that tell which top-level document a document is nested in. A
 * graph of more than one collection gets none, as there the color of the
 * collection tells more.
 *
 * @param nodes the documents of the graph.
 * @returns the color of each document by its id, empty for several collections.
 */
export function sectionColors(nodes: GraphNode[]): Map<string, string> {
  const colors = new Map<string, string>();
  if (new Set(nodes.map((node) => node.collectionId)).size > 1) {
    return colors;
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const roots = new Map<string, number>();

  for (const node of nodes) {
    let root = node;

    // The limit ends the walk if documents are nested in a circle.
    for (let depth = 0; depth < 20; depth++) {
      const parent = root.parentDocumentId
        ? byId.get(root.parentDocumentId)
        : undefined;
      if (!parent) {
        break;
      }
      root = parent;
    }

    const index = roots.get(root.id) ?? roots.size;
    roots.set(root.id, index);
    colors.set(node.id, colorPalette[index % colorPalette.length]);
  }
  return colors;
}

/**
 * The lines of the box that explains the colors of a graph of one
 * collection: one for each top-level document that has documents under it.
 *
 * @param nodes the documents of the graph.
 * @param colors the colors, see `sectionColors`.
 * @returns the top-level documents and their colors, in the order of the graph.
 */
export function sectionLegend(
  nodes: GraphNode[],
  colors: Map<string, string>
): LegendEntry[] {
  const ids = new Set(nodes.map((node) => node.id));

  return nodes.flatMap((node) => {
    const color = colors.get(node.id);
    const isRoot = !node.parentDocumentId || !ids.has(node.parentDocumentId);
    return color && isRoot ? [{ id: node.id, color }] : [];
  });
}

/**
 * The radius of the dot of a document. A document with more connections gets
 * a larger dot, by the square root so that the area follows the number.
 *
 * @param degree the number of documents that the document is connected to.
 * @param nodeSize the setting, from 0 (small) to 1 (large).
 * @returns the radius in pixels at a zoom of one.
 */
export function nodeRadius(degree: number, nodeSize = 0.5): number {
  return (3 + Math.min(9, Math.sqrt(degree) * 1.3)) * (0.5 + nodeSize);
}

/**
 * Find the document that a graph is drawn around.
 *
 * @param nodes the documents of the graph.
 * @param documentId the id of the document, or the id at the end of its path.
 * @returns the document, or undefined if the graph does not have it.
 */
export function centerNode(
  nodes: GraphNode[],
  documentId: string
): GraphNode | undefined {
  return nodes.find((node) => {
    if (node.id === documentId) {
      return true;
    }
    const slug = node.url.split("/").pop() ?? "";
    return slug === documentId || slug.split("-").pop() === documentId;
  });
}

const toggleKeys = [
  "showLinks",
  "showNesting",
  "showRelations",
  "showOrphans",
  "showArrows",
  "showLegend",
] as const;

const sliderKeys = [
  "nodeSize",
  "linkThickness",
  "textFade",
  "centerForce",
  "repelForce",
  "linkForce",
  "linkDistance",
] as const;
