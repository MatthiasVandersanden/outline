import type {
  DatabaseRow,
  DatabaseView,
  PropertyDefinition,
} from "@shared/types";
import { DatabaseViewType } from "@shared/types";
import type { RowGroup } from "@shared/utils/grouping";
import type { TimelinePoint, TimelineSpan } from "@shared/utils/timeline";

/** The width of the column with the titles, in pixels. */
export const titleWidth = 220;

/** The height of one row, in pixels. */
export const rowHeight = 38;

/** The height of the heading of a group, in pixels. */
export const groupHeight = 34;

/** The height of a row of the header, in pixels. */
export const headHeight = 27;

/** How far the bar of a row is from the top of the row, in pixels. */
export const barTop = 6;

/** The height of a bar, in pixels. */
export const barHeight = rowHeight - 13;

/** The attribute that marks the row of a document, with its id. */
export const rowAttribute = "data-timeline-row";

/**
 * What a timeline view stores as its color to give every bar the same color.
 * It is not the id of a property.
 */
export const oneColor = "none";

/** What a drag of a bar changes: all of it, or only its end. */
export type DragMode = "move" | "end";

/** A bar that is being dragged. */
export interface BarDrag {
  /** The id of the row of the bar. */
  rowId: string;
  /** Whether the whole bar moves, or only its end. */
  mode: DragMode;
  /** How many days the bar has been dragged. */
  days: number;
}

/** The heading of a group on the timeline. */
export interface GroupLine {
  kind: "group";
  /** The key of the group. */
  key: string;
  /** How many rows the group has. */
  count: number;
  /** Whether the rows of the group are hidden. */
  collapsed: boolean;
}

/** The row of a document on the timeline. */
export interface RowLine<T> {
  kind: "row";
  /** A key that differs for a row that is in two groups. */
  key: string;
  /** The row. */
  row: T;
  /** The days of the row. */
  span: TimelineSpan;
}

/** One line of the chart: the heading of a group or a row. */
export type Line<T> = GroupLine | RowLine<T>;

/** The lines of a timeline and where they are. */
export interface TimelineLines<T> {
  /** The lines from top to bottom. */
  lines: Line<T>[];
  /** The distance of each row from the top of the chart, by the id of the row. */
  tops: Map<string, number>;
  /** The height of all lines together, in pixels. */
  height: number;
}

/** The ids of the properties that group and color a timeline. */
export interface TimelineGrouping {
  /** The id of the property that the rows are grouped by, if any. */
  groupBy: string | undefined;
  /** The id of the property that colors the bars, if any. */
  colorBy: string | undefined;
}

/**
 * How a timeline view groups and colors its rows. A view that was saved
 * before timelines could be grouped names its color as the property that it
 * is grouped by, and has no color of its own. Such a view is colored by that
 * property and not grouped, as it was when it was saved. A view that is saved
 * now always has a color, which may be the one for a single color.
 *
 * @param view the ids that the view stores.
 * @returns the ids of the properties that group and color the rows.
 */
export function timelineGrouping(
  view: Pick<DatabaseView, "groupBy" | "colorBy">
): TimelineGrouping {
  if (view.colorBy === undefined) {
    return { groupBy: undefined, colorBy: view.groupBy };
  }
  return {
    groupBy: view.groupBy,
    colorBy: view.colorBy === oneColor ? undefined : view.colorBy,
  };
}

/**
 * Bring a timeline view that was saved before timelines could be grouped to
 * the shape that is saved now, see `timelineGrouping`. Other views, and
 * timeline views that have the shape already, are returned as they are.
 *
 * @param view the view as it is stored.
 * @returns the view in the shape that is saved now.
 */
export function migrateTimelineView(view: DatabaseView): DatabaseView {
  if (
    view.type !== DatabaseViewType.Timeline ||
    view.groupBy === undefined ||
    view.colorBy !== undefined
  ) {
    return view;
  }
  const { groupBy, ...rest } = view;
  return { ...rest, colorBy: groupBy };
}

/**
 * The change to a timeline view that groups its rows by a property, or stops
 * grouping them. The color of the view is stored with it, so that the view
 * does not read as one from before timelines could be grouped: the color
 * that the view has, or else the property itself if `colorable`, or else one
 * color.
 *
 * @param view the view.
 * @param groupBy the id of the property to group by, undefined for none.
 * @param colorable whether the property can color the bars.
 * @returns the fields of the view to change.
 */
export function timelineGroupPatch(
  view: Pick<DatabaseView, "colorBy">,
  groupBy: string | undefined,
  colorable: boolean
): Pick<DatabaseView, "groupBy" | "colorBy"> {
  if (!groupBy) {
    return { groupBy: undefined, colorBy: view.colorBy };
  }
  return {
    groupBy,
    colorBy: view.colorBy ?? (colorable ? groupBy : oneColor),
  };
}

/**
 * The bar of a row while it is dragged: moved as a whole, or made longer or
 * shorter at its end.
 *
 * @param span the days of the row.
 * @param drag the drag that is going on, if any.
 * @param rowId the id of the row.
 * @returns the days that the bar shows.
 */
export function draggedSpan(
  span: TimelineSpan,
  drag: BarDrag | null,
  rowId: string
): TimelineSpan {
  if (!drag || drag.rowId !== rowId || drag.days === 0) {
    return span;
  }
  if (drag.mode === "move") {
    return { start: span.start + drag.days, end: span.end + drag.days };
  }
  return { start: span.start, end: Math.max(span.start, span.end + drag.days) };
}

/**
 * Put the rows of a timeline in lines from top to bottom, each group under
 * its heading. The place of every row is known without measuring, so that
 * the arrows of dependencies can be drawn to it.
 *
 * @param groups the rows in their groups.
 * @param spans the days of the rows that have a date, by the id of the row.
 * @param grouped whether the groups have headings.
 * @param collapsed the keys of the groups whose rows are hidden.
 * @returns the lines, the place of each row and the height of all lines.
 */
export function timelineLines<T extends DatabaseRow>(
  groups: RowGroup<T>[],
  spans: ReadonlyMap<string, TimelineSpan>,
  grouped: boolean,
  collapsed: readonly string[]
): TimelineLines<T> {
  const lines: Line<T>[] = [];
  const tops = new Map<string, number>();
  let height = 0;

  for (const group of groups) {
    const isCollapsed = grouped && collapsed.includes(group.key);
    if (grouped) {
      lines.push({
        kind: "group",
        key: group.key,
        count: group.rows.length,
        collapsed: isCollapsed,
      });
      height += groupHeight;
    }
    if (isCollapsed) {
      continue;
    }
    for (const row of group.rows) {
      const span = spans.get(row.id);
      if (!span) {
        continue;
      }
      lines.push({ kind: "row", key: `${group.key}/${row.id}`, row, span });

      // A row that is in two groups has its arrows at the first one.
      if (!tops.has(row.id)) {
        tops.set(row.id, height);
      }
      height += rowHeight;
    }
  }

  return { lines, tops, height };
}

/**
 * Where the arrow of a dependency meets the bar of a row: it leaves a bar at
 * its end and arrives at a bar at its start.
 *
 * @param span the days that the bar shows.
 * @param top the distance of the row from the top of the chart.
 * @param side the side of the bar.
 * @param rangeStart the first day of the chart.
 * @param dayWidth the width of a day in pixels.
 * @returns the point, in pixels from the top left corner of the chart.
 */
export function barPoint(
  span: TimelineSpan,
  top: number,
  side: "start" | "end",
  rangeStart: number,
  dayWidth: number
): TimelinePoint {
  return {
    x:
      side === "end"
        ? (span.end + 1 - rangeStart) * dayWidth - 2
        : (span.start - rangeStart) * dayWidth + 2,
    y: top + barTop + barHeight / 2,
  };
}

/**
 * The ids of the rows that a row waits for.
 *
 * @param row the row.
 * @param dependency the relation property that holds them.
 * @returns the ids.
 */
export function waitsFor(
  row: DatabaseRow,
  dependency: PropertyDefinition
): string[] {
  const value = row.properties[dependency.id];
  return Array.isArray(value) ? value : [];
}

/**
 * How fast a chart scrolls while something is dragged near its edge.
 *
 * @param position the position of the pointer along the chart.
 * @param start where the part of the chart that scrolls starts.
 * @param end where it ends.
 * @param margin how close to an edge the pointer starts the scrolling.
 * @param maxSpeed the most pixels to scroll in one frame.
 * @returns the pixels to scroll in one frame, negative towards the start.
 */
export function edgeScrollSpeed(
  position: number,
  start: number,
  end: number,
  margin = 48,
  maxSpeed = 14
): number {
  if (end - start < margin * 2) {
    return 0;
  }
  if (position < start + margin) {
    return -Math.ceil(
      (Math.min(start + margin - position, margin) / margin) * maxSpeed
    );
  }
  if (position > end - margin) {
    return Math.ceil(
      (Math.min(position - (end - margin), margin) / margin) * maxSpeed
    );
  }
  return 0;
}
