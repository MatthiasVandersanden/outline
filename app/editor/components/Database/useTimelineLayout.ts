import * as React from "react";
import type { DatabaseView, PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import { groupRows } from "@shared/utils/grouping";
import type { TimelineDependency, TimelineSpan } from "@shared/utils/timeline";
import {
  timelineDependencies,
  timelineRange,
  timelineSpan,
} from "@shared/utils/timeline";
import { calendarProperty } from "./CalendarLayout";
import { groupDefinition } from "./Groups";
import type { Line } from "./timelineView";
import { timelineGrouping, timelineLines } from "./timelineView";
import type { Row } from "./types";

/** The properties that place, group and color the rows of a timeline. */
export interface TimelineProperties {
  /** The property with the first day of a row. */
  start: PropertyDefinition | undefined;
  /** The property with the last day of a row, if the view has one. */
  end: PropertyDefinition | undefined;
  /** The property that the rows are grouped by, if any. */
  groupBy: PropertyDefinition | undefined;
  /** The select property that gives the bars their color, if any. */
  color: PropertyDefinition | undefined;
  /** The relation property with the rows that a row waits for, if any. */
  dependency: PropertyDefinition | undefined;
}

/** The ids of the properties that a timeline view names. */
type TimelineOptions = Pick<
  DatabaseView,
  | "dateProperty"
  | "endDateProperty"
  | "groupBy"
  | "colorBy"
  | "dependencyProperty"
>;

/** Everything that a timeline needs to know to draw its rows. */
export interface TimelineLayoutData extends TimelineProperties {
  /** The days of the rows that have a date, by the id of the row. */
  spans: ReadonlyMap<string, TimelineSpan>;
  /** The rows that have a date. */
  dated: Row[];
  /** All rows, by their id. */
  rowsById: ReadonlyMap<string, Row>;
  /** The lines of the chart from top to bottom. */
  lines: Line<Row>[];
  /** The distance of each row from the top of the chart, by its id. */
  tops: ReadonlyMap<string, number>;
  /** The height of all lines together, in pixels. */
  height: number;
  /** The first and the last day that the chart shows. */
  range: TimelineSpan;
  /** Which row waits for which. */
  dependencies: TimelineDependency[];
}

/**
 * The properties that a timeline view uses: the start that the view names
 * or else the first date property, and the optional end, grouping, color and
 * dependencies.
 *
 * @param definitions the properties of the database.
 * @param view the ids that the view names.
 * @returns the properties.
 */
export function timelineProperties(
  definitions: PropertyDefinition[],
  view: TimelineOptions
): TimelineProperties {
  const start = calendarProperty(definitions, view.dateProperty);
  const { groupBy, colorBy } = timelineGrouping(view);

  return {
    start,
    end: definitions.find(
      (item) =>
        item.id === view.endDateProperty &&
        item.type === PropertyType.Date &&
        item.id !== start?.id
    ),
    groupBy: groupDefinition(definitions, groupBy),
    color: definitions.find(
      (item) => item.id === colorBy && item.type === PropertyType.Select
    ),
    dependency: definitions.find(
      (item) =>
        item.id === view.dependencyProperty &&
        item.type === PropertyType.Relation
    ),
  };
}

/**
 * Work out what a timeline shows: the properties that it uses, the days of
 * every row, the lines of the chart and the dependencies between the rows.
 * The result only changes with the rows, the properties, the view and the
 * collapsed groups, so that dragging a bar or hovering one does not compute
 * it again.
 *
 * @param rows the rows of the view.
 * @param definitions the properties of the database.
 * @param view the view.
 * @param collapsed the keys of the groups whose rows are hidden.
 * @param today the number of the current day.
 * @returns what the timeline shows.
 */
export function useTimelineLayout(
  rows: Row[],
  definitions: PropertyDefinition[],
  view: DatabaseView,
  collapsed: readonly string[],
  today: number
): TimelineLayoutData {
  const { dateProperty, endDateProperty, groupBy, colorBy } = view;
  const { dependencyProperty } = view;
  const properties = React.useMemo(
    () =>
      timelineProperties(definitions, {
        dateProperty,
        endDateProperty,
        groupBy,
        colorBy,
        dependencyProperty,
      }),
    [
      definitions,
      dateProperty,
      endDateProperty,
      groupBy,
      colorBy,
      dependencyProperty,
    ]
  );
  const { start, end, dependency } = properties;
  const group = properties.groupBy;

  const dates = React.useMemo(() => {
    const spans = new Map<string, TimelineSpan>();
    const rowsById = new Map<string, Row>();
    let first = today;
    let last = today;

    for (const row of rows) {
      rowsById.set(row.id, row);
      const span = start
        ? timelineSpan(
            row.properties[start.id],
            end ? row.properties[end.id] : undefined
          )
        : undefined;
      if (span) {
        first = spans.size ? Math.min(first, span.start) : span.start;
        last = spans.size ? Math.max(last, span.end) : span.end;
        spans.set(row.id, span);
      }
    }

    return {
      spans,
      rowsById,
      dated: rows.filter((row) => spans.has(row.id)),
      range: timelineRange([{ start: first, end: last }], today),
    };
  }, [rows, start, end, today]);
  const { spans, dated } = dates;

  const placed = React.useMemo(
    () =>
      timelineLines(
        group ? groupRows(dated, group) : [{ key: "", rows: dated }],
        spans,
        !!group,
        collapsed
      ),
    [dated, spans, group, collapsed]
  );

  const dependencies = React.useMemo(
    () => (dependency ? timelineDependencies(dated, dependency.id) : []),
    [dated, dependency]
  );

  return { ...properties, ...dates, ...placed, dependencies };
}
