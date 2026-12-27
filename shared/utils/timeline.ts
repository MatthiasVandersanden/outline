import { TimelineScale } from "../types";

const millisecondsPerDay = 86400000;

/** The first and the last day of a bar on a timeline, as day numbers. */
export interface TimelineSpan {
  /** The first day. */
  start: number;
  /** The last day, the same as the first for a bar of one day. */
  end: number;
}

/** The width of one day in pixels at each scale. */
export const timelineDayWidth: Record<TimelineScale, number> = {
  [TimelineScale.Week]: 44,
  [TimelineScale.Month]: 20,
  [TimelineScale.Quarter]: 7,
};

/**
 * The number of a day, counted from 1 January 1970. Days are numbered
 * without a time zone, so that a bar has the same length everywhere.
 *
 * @param value a day such as 2026-12-05, or a time that starts with one.
 * @returns the number of the day, undefined if the value is not a day.
 */
export function dayNumber(value: unknown): number | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) {
    return undefined;
  }
  const time = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
  const date = new Date(time);

  // A day that does not exist, such as 30 February, rolls over.
  if (date.getUTCDate() !== Number(match[3])) {
    return undefined;
  }
  return Math.round(time / millisecondsPerDay);
}

/**
 * The day of a day number.
 *
 * @param day the number of the day.
 * @returns the day, such as 2026-12-05.
 */
export function dayOfNumber(day: number): string {
  return new Date(day * millisecondsPerDay).toISOString().slice(0, 10);
}

/**
 * The number of the day that it is for the reader.
 *
 * @param now the current time.
 * @returns the number of the day.
 */
export function todayNumber(now: Date = new Date()): number {
  return Math.round(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) /
      millisecondsPerDay
  );
}

/**
 * The days that a row covers on a timeline.
 *
 * @param start the value of the start property.
 * @param end the value of the end property, if the view has one.
 * @returns the span, undefined if the row has no start. An end before the
 * start is ignored.
 */
export function timelineSpan(
  start: unknown,
  end?: unknown
): TimelineSpan | undefined {
  const first = dayNumber(start);
  if (first === undefined) {
    return undefined;
  }
  const last = dayNumber(end);

  return {
    start: first,
    end: last === undefined || last < first ? first : last,
  };
}

/**
 * The days that a timeline shows: all bars and today, with room on both
 * sides, from the first day of a month to the last day of a month.
 *
 * @param spans the bars.
 * @param today the number of today.
 * @param padding the days of room before the first and after the last bar.
 * @returns the first and the last day shown.
 */
export function timelineRange(
  spans: TimelineSpan[],
  today: number,
  padding = 21
): TimelineSpan {
  const first = Math.min(today, ...spans.map((span) => span.start)) - padding;
  const last = Math.max(today, ...spans.map((span) => span.end)) + padding;
  const from = new Date(first * millisecondsPerDay);
  const to = new Date(last * millisecondsPerDay);

  return {
    start: Math.round(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1) /
        millisecondsPerDay
    ),
    end: Math.round(
      Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0) /
        millisecondsPerDay
    ),
  };
}

/** A month on the header of a timeline. */
export interface TimelineMonth {
  /** The year. */
  year: number;
  /** The month, counted from zero. */
  month: number;
  /** The number of the first day of the month that is shown. */
  start: number;
  /** How many days of the month are shown. */
  days: number;
}

/**
 * The months that a range of days covers.
 *
 * @param range the first and the last day shown.
 * @returns the months in order.
 */
export function timelineMonths(range: TimelineSpan): TimelineMonth[] {
  const months: TimelineMonth[] = [];
  let day = range.start;

  while (day <= range.end) {
    const date = new Date(day * millisecondsPerDay);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const next = Math.round(Date.UTC(year, month + 1, 1) / millisecondsPerDay);
    const days = Math.min(next, range.end + 1) - day;
    months.push({ year, month, start: day, days });
    day += days;
  }
  return months;
}

/**
 * The day of the week of a day number.
 *
 * @param day the number of the day.
 * @returns 0 for Sunday to 6 for Saturday.
 */
export function weekdayOf(day: number): number {
  return new Date(day * millisecondsPerDay).getUTCDay();
}

/** One row waiting for another on a timeline. */
export interface TimelineDependency {
  /** The id of the row that comes first. */
  from: string;
  /** The id of the row that waits for it. */
  to: string;
}

/**
 * The dependencies between the rows of a timeline. A row waits for the rows
 * that its relation property names.
 *
 * @param rows the rows that the timeline shows.
 * @param propertyId the id of the relation property with the rows to wait for.
 * @returns the dependencies between rows that are both shown, without
 * duplicates and without rows that wait for themselves.
 */
export function timelineDependencies(
  rows: DependentRow[],
  propertyId: string
): TimelineDependency[] {
  const shown = new Set(rows.map((row) => row.id));
  const seen = new Set<string>();
  const dependencies: TimelineDependency[] = [];

  for (const row of rows) {
    const value = row.properties[propertyId];
    if (!Array.isArray(value)) {
      continue;
    }
    for (const from of value) {
      const key = `${from}>${row.id}`;
      if (
        typeof from !== "string" ||
        from === row.id ||
        !shown.has(from) ||
        seen.has(key)
      ) {
        continue;
      }
      seen.add(key);
      dependencies.push({ from, to: row.id });
    }
  }
  return dependencies;
}

/**
 * Whether a new dependency would make rows wait for each other in a circle.
 *
 * @param dependencies the dependencies that exist.
 * @param from the id of the row that would come first.
 * @param to the id of the row that would wait for it.
 * @returns true if `from` already waits for `to`, directly or through other
 * rows, or if both are the same row.
 */
export function createsDependencyCycle(
  dependencies: TimelineDependency[],
  from: string,
  to: string
): boolean {
  const visited = new Set<string>();
  const queue = [to];

  // Follow the rows that wait for `to`: reaching `from` closes a circle.
  while (queue.length) {
    const current = queue.pop();
    if (current === undefined || visited.has(current)) {
      continue;
    }
    if (current === from) {
      return true;
    }
    visited.add(current);
    for (const dependency of dependencies) {
      if (dependency.from === current) {
        queue.push(dependency.to);
      }
    }
  }
  return false;
}

/**
 * Whether a row starts before the row that it waits for has ended.
 *
 * @param first the days of the row that comes first.
 * @param waiting the days of the row that waits for it.
 * @returns true if the dates contradict the dependency.
 */
export function isDependencyConflict(
  first: TimelineSpan,
  waiting: TimelineSpan
): boolean {
  return waiting.start <= first.end;
}

/** A point on a timeline, in pixels. */
export interface TimelinePoint {
  /** The distance from the left. */
  x: number;
  /** The distance from the top. */
  y: number;
}

/** The measures of the arrow of a dependency, in pixels. */
export interface DependencyPathOptions {
  /** How far the arrow runs straight out of and into a bar. */
  stub: number;
  /** The height of a row, to pass between two rows. */
  rowHeight: number;
}

/**
 * The corners of the arrow of a dependency: out of the end of one bar and
 * into the start of another, with horizontal and vertical lines only.
 *
 * @param from the end of the bar that comes first.
 * @param to the start of the bar that waits for it.
 * @param options the measures of the arrow.
 * @returns the points of the line, the first and the last included.
 */
export function dependencyPoints(
  from: TimelinePoint,
  to: TimelinePoint,
  options: DependencyPathOptions
): TimelinePoint[] {
  const { stub, rowHeight } = options;

  if (from.y === to.y) {
    return [from, to];
  }

  const out = from.x + stub;

  // With room between the bars, one bend down and one bend in is enough.
  if (to.x - stub >= out) {
    return [from, { x: out, y: from.y }, { x: out, y: to.y }, to];
  }

  // Otherwise the arrow goes back between the two rows.
  const between = from.y + (to.y > from.y ? rowHeight / 2 : -rowHeight / 2);
  const back = to.x - stub;

  return [
    from,
    { x: out, y: from.y },
    { x: out, y: between },
    { x: back, y: between },
    { x: back, y: to.y },
    to,
  ];
}

/**
 * The SVG path of a line through points, with rounded corners.
 *
 * @param points the points of the line.
 * @param radius the radius of the corners, made smaller where a line is short.
 * @returns the `d` attribute of the path.
 */
export function roundedPath(points: TimelinePoint[], radius: number): string {
  // A point without a position, such as one measured before layout, would
  // make the whole path invalid.
  if (
    !points.length ||
    points.some(
      (point) => !Number.isFinite(point.x) || !Number.isFinite(point.y)
    )
  ) {
    return "";
  }

  const parts = [`M ${points[0].x} ${points[0].y}`];

  for (let index = 1; index < points.length; index++) {
    const corner = points[index];
    const next = points[index + 1];
    if (!next) {
      parts.push(`L ${corner.x} ${corner.y}`);
      continue;
    }

    const previous = points[index - 1];
    const before = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const after = Math.hypot(next.x - corner.x, next.y - corner.y);
    const size = Math.min(radius, before / 2, after / 2);
    if (size <= 0) {
      parts.push(`L ${corner.x} ${corner.y}`);
      continue;
    }

    const startX = corner.x - ((corner.x - previous.x) / before) * size;
    const startY = corner.y - ((corner.y - previous.y) / before) * size;
    const endX = corner.x + ((next.x - corner.x) / after) * size;
    const endY = corner.y + ((next.y - corner.y) / after) * size;
    parts.push(
      `L ${startX} ${startY}`,
      `Q ${corner.x} ${corner.y} ${endX} ${endY}`
    );
  }
  return parts.join(" ");
}

/** A row as far as its dependencies are concerned. */
interface DependentRow {
  /** The id of the row. */
  id: string;
  /** The property values of the row. */
  properties: Record<string, unknown>;
}
