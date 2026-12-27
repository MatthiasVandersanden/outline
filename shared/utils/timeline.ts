const millisecondsPerDay = 86400000;

/** The first and the last day of a bar on a timeline, as day numbers. */
export interface TimelineSpan {
  /** The first day. */
  start: number;
  /** The last day, the same as the first for a bar of one day. */
  end: number;
}

/** How much time a timeline shows at once. */
export enum TimelineScale {
  Week = "week",
  Month = "month",
  Quarter = "quarter",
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
