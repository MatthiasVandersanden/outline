import { DatabaseViewType } from "@shared/types";

/** The number of rows that a view shows before the reader asks for more. */
export const initialRowCount = 10;

/** The number of rows that "Show more" adds. */
export const rowCountStep = 25;

/** The number of properties that a new view shows next to the title. */
export const initialColumnCount = 4;

/** The layouts that list rows one after another, and so can be cut short. */
const limitedTypes: ReadonlySet<DatabaseViewType> = new Set([
  DatabaseViewType.Table,
  DatabaseViewType.List,
  DatabaseViewType.Gallery,
  DatabaseViewType.Feed,
]);

/**
 * Whether a layout shows only the first rows until the reader asks for more.
 * A board limits each of its columns itself. A calendar, a timeline, a chart
 * and a map need every row to be right.
 *
 * @param type the layout of the view.
 * @returns true if the rows of the layout are cut short.
 */
export function isLimitedView(type: DatabaseViewType): boolean {
  return limitedTypes.has(type);
}

/** The rows that show, and how many do not. */
export interface LimitedRows<T> {
  /** The rows that show. The given list itself when nothing is cut. */
  rows: T[];
  /** The number of rows that are left out. */
  hiddenCount: number;
}

/**
 * Cut a list of rows to the first ones.
 *
 * @param rows the rows in the order of the view.
 * @param limit the most rows to show.
 * @returns the rows that show and the number that are left out.
 */
export function limitRows<T>(rows: T[], limit: number): LimitedRows<T> {
  const count = Math.max(0, Math.floor(limit));

  if (rows.length <= count) {
    return { rows, hiddenCount: 0 };
  }

  return { rows: rows.slice(0, count), hiddenCount: rows.length - count };
}

/**
 * The properties that a new view hides: all but the first few, so that the
 * view starts out easy to read. The title always shows.
 *
 * @param propertyIds the ids of the properties of the database, in order.
 * @param visible the number of properties that the view shows.
 * @returns the ids of the properties to hide.
 */
export function defaultHiddenProperties(
  propertyIds: readonly string[],
  visible = initialColumnCount
): string[] {
  return propertyIds.slice(Math.max(0, visible));
}
