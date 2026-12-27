import type { Node as ProsemirrorNode } from "prosemirror-model";
import { layoutMarker } from "../rules/layout";

/** The names of the nodes that contain layout items, such as columns. */
const layoutContainers = new Set(["columns", "tabs"]);

/**
 * Get how many layout containers are nested at and below a node, counted
 * along the deepest path.
 *
 * @param node the node to measure.
 * @returns the number of nested layout containers.
 */
export function layoutHeight(node: ProsemirrorNode): number {
  let deepest = 0;
  node.forEach((child) => {
    if (!child.isTextblock && !child.isLeaf) {
      deepest = Math.max(deepest, layoutHeight(child));
    }
  });
  return deepest + (layoutContainers.has(node.type.name) ? 1 : 0);
}

/**
 * Get the Markdown delimiter of a layout container or one of its items. An
 * outer delimiter is always longer than the ones nested in it, so that a
 * nested delimiter never closes it.
 *
 * @param node the container node, or the item node.
 * @returns the delimiter.
 */
export function layoutFence(node: ProsemirrorNode): string {
  const height = layoutHeight(node);

  return layoutContainers.has(node.type.name)
    ? layoutMarker.repeat(2 * height + 2)
    : layoutMarker.repeat(2 * height + 3);
}
