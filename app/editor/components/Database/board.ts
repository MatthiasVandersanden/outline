/**
 * The position of every item of a list, to compare the order of two items
 * without searching the list for each.
 *
 * @param items the items in order.
 * @returns the index of each item.
 */
export function orderOf<T>(items: readonly T[]): Map<T, number> {
  return new Map(items.map((item, index) => [item, index]));
}

/**
 * The rows of a column of a board with the dragged row where it lands, which
 * is where the order of the view puts it.
 *
 * @param columnRows the rows of the column, in the order of the view.
 * @param order the position of every row of the board in the view.
 * @param dragged the row that is dragged over the column.
 * @returns the rows of the column and the dragged row, in order.
 */
export function rowsWithPreview<T>(
  columnRows: readonly T[],
  order: ReadonlyMap<T, number>,
  dragged: T
): T[] {
  const position = order.get(dragged) ?? Infinity;
  const index = columnRows.findIndex(
    (row) => (order.get(row) ?? Infinity) > position
  );

  return index === -1
    ? [...columnRows, dragged]
    : [...columnRows.slice(0, index), dragged, ...columnRows.slice(index)];
}

/** A rectangle on the screen, as an element reports its box. */
interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Whether a point is inside a box. It tells whether a drag left an element in
 * browsers that do not say which element the drag moved to.
 *
 * @param box the box of the element.
 * @param x the horizontal position of the pointer.
 * @param y the vertical position of the pointer.
 * @returns true if the point is inside the box.
 */
export function isInside(box: Box, x: number, y: number): boolean {
  return x > box.left && x < box.right && y > box.top && y < box.bottom;
}
