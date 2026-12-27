import { observer } from "mobx-react";
import { CloseIcon, CollapsedIcon, PlusIcon } from "outline-icons";
import { readableColor } from "polished";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useHistory } from "react-router-dom";
import { toast } from "sonner";
import styled, { useTheme } from "styled-components";
import { s } from "@shared/styles";
import type {
  DatabaseView,
  PropertyDefinition,
  PropertyValues,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import { groupRows } from "@shared/utils/grouping";
import type {
  TimelineDependency,
  TimelinePoint,
  TimelineSpan,
} from "@shared/utils/timeline";
import {
  TimelineScale,
  createsDependencyCycle,
  dayOfNumber,
  dependencyPoints,
  isDependencyConflict,
  roundedPath,
  timelineDependencies,
  timelineDayWidth,
  timelineMonths,
  timelineRange,
  timelineSpan,
  todayNumber,
  weekdayOf,
} from "@shared/utils/timeline";
import NudeButton from "~/components/NudeButton";
import { Chip } from "~/components/Properties/PropertyValueEditor";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import { calendarProperty } from "./CalendarLayout";
import { groupDefaults, groupDefinition, useGroupLabel } from "./Groups";
import { Empty, NewRowButton } from "./Layouts";
import type { LayoutProps, Row } from "./types";

/** The width of the column with the titles, in pixels. */
const titleWidth = 220;

/** The height of one row, in pixels. */
const rowHeight = 38;

/** The height of the heading of a group, in pixels. */
const groupHeight = 34;

/** The height of a row of the header, in pixels. */
const headHeight = 27;

/** How far the bar of a row is from the top of the row, in pixels. */
const barTop = 6;

/** The height of a bar, in pixels. */
const barHeight = rowHeight - 13;

/** The measures of the arrow of a dependency. */
const arrowOptions = { stub: 12, radius: 5, rowHeight };

/** The attribute that marks the row of a document, with its id. */
const rowAttribute = "data-timeline-row";

/** How far the pointer moves before a press on a bar becomes a drag. */
const dragThreshold = 4;

/** What a drag of a bar changes. */
type DragMode = "move" | "end";

/** How the arrow of a dependency is drawn. */
type ArrowKind = "normal" | "active" | "conflict";

const arrowKinds: ArrowKind[] = ["normal", "active", "conflict"];

/** The arrow of a dependency, ready to draw. */
interface ArrowShape {
  /** The dependency. */
  item: TimelineDependency;
  /** The `d` attribute of the path. */
  path: string;
  /** How the arrow is drawn. */
  kind: ArrowKind;
  /** What the arrow stands for, in words. */
  title: string;
  /** The middle of the arrow, where the button to remove it goes. */
  middle: TimelinePoint;
  /** Whether the user can remove the dependency. */
  removable: boolean;
  /** Whether the arrow is selected. */
  selected: boolean;
}

/** A bar that is being dragged. */
interface Drag {
  /** The id of the row of the bar. */
  rowId: string;
  /** Whether the whole bar moves, or only its end. */
  mode: DragMode;
  /** Where the pointer was pressed, in pixels from the left of the window. */
  originX: number;
  /** How many days the bar has been dragged. */
  days: number;
  /** Whether the pointer has moved far enough to count as a drag. */
  moved: boolean;
}

/** A dependency that is being drawn from the end of a bar. */
interface PendingLink {
  /** The id of the row that comes first. */
  fromId: string;
  /** Where the pointer is, in pixels from the left of the chart. */
  x: number;
  /** Where the pointer is, in pixels from the top of the chart. */
  y: number;
}

/** The heading of a group on the timeline. */
interface GroupLine {
  kind: "group";
  /** The key of the group. */
  key: string;
  /** How many rows the group has. */
  count: number;
  /** Whether the rows of the group are hidden. */
  collapsed: boolean;
}

/** The row of a document on the timeline. */
interface RowLine {
  kind: "row";
  /** A key that differs for a row that is in two groups. */
  key: string;
  /** The row. */
  row: Row;
  /** The days of the row. */
  span: TimelineSpan;
}

/** One line of the chart: the heading of a group or a row. */
type Line = GroupLine | RowLine;

/** The properties that place a row on a timeline. */
interface TimelineProperties {
  /** The property with the first day of a row. */
  start: PropertyDefinition | undefined;
  /** The property with the last day of a row, if the view has one. */
  end: PropertyDefinition | undefined;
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

/**
 * The properties that a timeline view uses: the start that the view names
 * or else the first date property, and the optional end, color and
 * dependencies. Without a color of its own, the view takes the colors of the
 * property that it is grouped by.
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

  return {
    start,
    end: definitions.find(
      (item) =>
        item.id === view.endDateProperty &&
        item.type === PropertyType.Date &&
        item.id !== start?.id
    ),
    color: definitions.find(
      (item) =>
        item.id === (view.colorBy ?? view.groupBy) &&
        item.type === PropertyType.Select
    ),
    dependency: definitions.find(
      (item) =>
        item.id === view.dependencyProperty &&
        item.type === PropertyType.Relation
    ),
  };
}

// The bar of a row while it is dragged: moved as a whole, or made longer or
// shorter at its end.
function draggedSpan(span: TimelineSpan, drag: Drag | null, rowId: string) {
  if (!drag || drag.rowId !== rowId) {
    return span;
  }
  if (drag.mode === "move") {
    return { start: span.start + drag.days, end: span.end + drag.days };
  }
  return { start: span.start, end: Math.max(span.start, span.end + drag.days) };
}

// The ids of the rows that a row waits for.
function waitsFor(row: Row, dependency: PropertyDefinition): string[] {
  const value = row.properties[dependency.id];
  return Array.isArray(value) ? value : [];
}

/**
 * Shows the rows as bars over time, from a start date to an optional end
 * date, like a Gantt chart. A bar can be dragged to another day, and its end
 * can be dragged to make it longer or shorter. The rows can be grouped, and
 * an arrow shows which row waits for which.
 *
 * @param props the rows, the view and the handlers.
 * @returns the timeline.
 */
export const TimelineLayout = observer(function TimelineLayout_(
  props: LayoutProps
) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const history = useHistory();
  const locale = useUserLocale()?.replace("_", "-");
  const theme = useTheme();
  const label = useGroupLabel();
  const markerId = React.useId();
  const { rows, definitions, view, canCreate, onCreate, onViewChange } = props;
  const { start, end, color, dependency } = timelineProperties(
    definitions,
    view
  );
  const groupBy = groupDefinition(definitions, view.groupBy);
  const [localScale, setLocalScale] = React.useState<TimelineScale>();
  const scale = localScale ?? view.scale ?? TimelineScale.Month;
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [link, setLink] = React.useState<PendingLink | null>(null);
  const [active, setActive] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<TimelineDependency | null>(
    null
  );
  const [collapsed, setCollapsed] = React.useState<readonly string[]>([]);
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
  const [overlay, setOverlay] = React.useState<SVGSVGElement | null>(null);
  const today = todayNumber();
  const dayWidth = timelineDayWidth[scale];

  const spans = new Map<string, TimelineSpan>();
  for (const row of rows) {
    const span = start
      ? timelineSpan(
          row.properties[start.id],
          end ? row.properties[end.id] : undefined
        )
      : undefined;
    if (span) {
      spans.set(row.id, span);
    }
  }
  const dated = rows.filter((row) => spans.has(row.id));
  const bars = [...spans.values()].map((span) => ({ span }));

  // The lines of the chart from top to bottom. The place of every row is
  // known without measuring, so that the arrows can be drawn to it.
  const lines: Line[] = [];
  const tops = new Map<string, number>();
  let height = 0;
  const groups = groupBy
    ? groupRows(dated, groupBy)
    : [{ key: "", rows: dated }];

  for (const group of groups) {
    const isCollapsed = !!groupBy && collapsed.includes(group.key);
    if (groupBy) {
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

  const first = bars.length
    ? Math.min(...bars.map((bar) => bar.span.start))
    : today;
  const last = bars.length
    ? Math.max(...bars.map((bar) => bar.span.end))
    : today;
  const range = React.useMemo(
    () => timelineRange([{ start: first, end: last }], today),
    [first, last, today]
  );
  const months = timelineMonths(range);
  const totalDays = range.end - range.start + 1;
  const offsetOf = (day: number) => (day - range.start) * dayWidth;

  const scrollToDay = React.useCallback(
    (day: number) => {
      scroller?.scrollTo({
        left: Math.max((day - range.start) * dayWidth - 80, 0),
      });
    },
    [scroller, range.start, dayWidth]
  );

  // Open on today, and stay there when the scale changes.
  React.useLayoutEffect(() => {
    scrollToDay(today);
  }, [scrollToDay, today]);

  if (!start) {
    return (
      <Empty>
        {t(
          "A timeline needs a date property to place documents by. Add a date property to this database."
        )}
      </Empty>
    );
  }

  const canSetDates = start.type === PropertyType.Date;
  const canEdit = (row: Row) =>
    !!policies.abilities(row.id).update && !row.document.isLocked;
  const canChange = (row: Row) => canSetDates && canEdit(row);
  const dependencies = dependency
    ? timelineDependencies(dated, dependency.id)
    : [];
  const shownSpan = (rowId: string) => {
    const span = spans.get(rowId);
    return span ? draggedSpan(span, drag, rowId) : undefined;
  };

  // Where an arrow leaves the bar of a row, and where it arrives at one.
  const endOf = (rowId: string): TimelinePoint | undefined => {
    const span = shownSpan(rowId);
    const top = tops.get(rowId);
    return span && top !== undefined
      ? {
          x: offsetOf(span.end + 1) - 2,
          y: top + barTop + barHeight / 2,
        }
      : undefined;
  };
  const startOf = (rowId: string): TimelinePoint | undefined => {
    const span = shownSpan(rowId);
    const top = tops.get(rowId);
    return span && top !== undefined
      ? { x: offsetOf(span.start) + 2, y: top + barTop + barHeight / 2 }
      : undefined;
  };

  const handleScale = (value: TimelineScale) => {
    setLocalScale(value);
    onViewChange?.({ scale: value });
  };

  const handleToggleGroup = (key: string) => {
    setSelected(null);
    setCollapsed((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
    );
  };

  const saveDependencies = (row: Row, ids: string[]) => {
    if (!dependency) {
      return;
    }
    row.document.setProperty(dependency.id, ids).catch(() => {
      toast.error(t("The dependency could not be saved."));
    });
  };

  const handleRemoveDependency = (item: TimelineDependency) => {
    const row = rows.find((candidate) => candidate.id === item.to);
    setSelected(null);
    if (!row || !dependency || !canEdit(row)) {
      return;
    }
    saveDependencies(
      row,
      waitsFor(row, dependency).filter((id) => id !== item.from)
    );
  };

  // The pointer in pixels from the top left corner of the chart.
  const pointOf = (event: React.PointerEvent): TimelinePoint | undefined => {
    const box = overlay?.getBoundingClientRect();
    return box
      ? { x: event.clientX - box.left, y: event.clientY - box.top }
      : undefined;
  };

  const handleLinkStart = (
    event: React.PointerEvent<HTMLElement>,
    row: Row
  ) => {
    const point = pointOf(event);
    if (event.button !== 0 || !point) {
      return;
    }
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(null);
    setLink({ fromId: row.id, ...point });
  };

  const handleLinkMove = (event: React.PointerEvent) => {
    const point = pointOf(event);
    if (link && point) {
      setLink({ fromId: link.fromId, ...point });
    }
  };

  const handleLinkEnd = (event: React.PointerEvent) => {
    event.stopPropagation();
    if (!link || !dependency) {
      return;
    }
    setLink(null);

    // The pointer is captured by the dot, so the row under it is looked up.
    const targetId = window.document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((element) =>
        element.closest(`[${rowAttribute}]`)?.getAttribute(rowAttribute)
      )
      .find((id) => !!id);
    const target = rows.find((row) => row.id === targetId);
    if (!target || target.id === link.fromId) {
      return;
    }

    const existing = waitsFor(target, dependency);
    if (existing.includes(link.fromId)) {
      return;
    }
    if (!canEdit(target)) {
      toast.error(t("You cannot change that document."));
      return;
    }
    if (createsDependencyCycle(dependencies, link.fromId, target.id)) {
      toast.error(
        t(
          "These documents would wait for each other. Remove the other dependency first."
        )
      );
      return;
    }
    saveDependencies(target, [...existing, link.fromId]);
  };

  const save = (row: Row, span: TimelineSpan) => {
    const values: PropertyValues = { [start.id]: dayOfNumber(span.start) };
    if (end && (span.end !== span.start || row.properties[end.id])) {
      values[end.id] = dayOfNumber(span.end);
    }
    row.document.setProperties(values).catch(() => {
      toast.error(t("The property could not be saved."));
    });
  };

  const handlePointerDown = (
    event: React.PointerEvent<HTMLElement>,
    row: Row,
    mode: DragMode
  ) => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      rowId: row.id,
      mode,
      originX: event.clientX,
      days: 0,
      moved: false,
    });
  };

  const handlePointerMove = (event: React.PointerEvent, row: Row) => {
    if (!drag || drag.rowId !== row.id) {
      return;
    }
    const distance = event.clientX - drag.originX;
    const moved = drag.moved || Math.abs(distance) > dragThreshold;
    if (!moved) {
      return;
    }
    const days = canChange(row) ? Math.round(distance / dayWidth) : 0;
    if (days !== drag.days || !drag.moved) {
      setDrag({ ...drag, days, moved });
    }
  };

  const handlePointerUp = (row: Row, span: TimelineSpan) => {
    if (!drag || drag.rowId !== row.id) {
      return;
    }
    setDrag(null);

    // A press without a drag opens the document, like a link.
    if (!drag.moved) {
      history.push(row.document.path);
      return;
    }
    if (drag.days !== 0) {
      save(row, draggedSpan(span, drag, row.id));
    }
  };

  const handleKeyDown = (
    event: React.KeyboardEvent,
    row: Row,
    span: TimelineSpan
  ) => {
    if (event.key === "Enter") {
      history.push(row.document.path);
      return;
    }
    const step =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step || !canChange(row)) {
      return;
    }
    event.preventDefault();
    save(
      row,
      event.shiftKey && end
        ? { start: span.start, end: Math.max(span.start, span.end + step) }
        : { start: span.start + step, end: span.end + step }
    );
  };

  const formatDay = (day: number) =>
    new Date(`${dayOfNumber(day)}T00:00:00`).toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const describe = (span: TimelineSpan) =>
    span.end > span.start
      ? `${formatDay(span.start)} – ${formatDay(span.end)}`
      : formatDay(span.start);

  const scales: [TimelineScale, string][] = [
    [TimelineScale.Week, t("Week")],
    [TimelineScale.Month, t("Month")],
    [TimelineScale.Quarter, t("Quarter")],
  ];
  const arrowColors: Record<ArrowKind, string> = {
    normal: theme.textTertiary,
    active: theme.accent,
    conflict: theme.danger,
  };
  const titleOf = (rowId: string) =>
    rows.find((row) => row.id === rowId)?.title || t("Untitled");
  const arrows: ArrowShape[] = [];

  // An arrow whose row is in a collapsed group has no place and is left out.
  for (const item of dependencies) {
    const from = endOf(item.from);
    const to = startOf(item.to);
    const first = shownSpan(item.from);
    const waiting = shownSpan(item.to);
    const target = rows.find((row) => row.id === item.to);
    if (!from || !to || !first || !waiting || !target) {
      continue;
    }
    const points = dependencyPoints(from, to, arrowOptions);
    const middle = Math.floor(points.length / 2);
    const isSelected = selected?.from === item.from && selected?.to === item.to;

    arrows.push({
      item,
      path: roundedPath(points, arrowOptions.radius),
      kind: isDependencyConflict(first, waiting)
        ? "conflict"
        : isSelected || active === item.from || active === item.to
          ? "active"
          : "normal",
      title: t(
        "{{ waiting }} waits for {{ first }}. Press Delete to remove this dependency.",
        { waiting: titleOf(item.to), first: titleOf(item.from) }
      ),
      middle: {
        x: (points[middle - 1].x + points[middle].x) / 2,
        y: (points[middle - 1].y + points[middle].y) / 2,
      },
      removable: canEdit(target),
      selected: isSelected,
    });
  }
  const selectedArrow = arrows.find((arrow) => arrow.selected);
  const linkFrom = link ? endOf(link.fromId) : undefined;
  const dayNumbers =
    scale === TimelineScale.Quarter
      ? []
      : Array.from({ length: totalDays }, (_, index) => range.start + index);

  return (
    <div>
      <Header>
        <Legend>
          {end
            ? t("{{ start }} to {{ end }}", {
                start: start.name,
                end: end.name,
              })
            : start.name}
        </Legend>
        <Scales role="group" aria-label={t("Scale")}>
          {scales.map(([value, label]) => (
            <ScaleButton
              key={value}
              aria-pressed={scale === value}
              $active={scale === value}
              onClick={() => handleScale(value)}
            >
              {label}
            </ScaleButton>
          ))}
        </Scales>
        <Tooltip content={t("Scroll to today")}>
          <TodayButton onClick={() => scrollToDay(today)}>
            {t("Today")}
          </TodayButton>
        </Tooltip>
      </Header>
      <Scroller ref={setScroller}>
        <Canvas style={{ width: titleWidth + totalDays * dayWidth }}>
          <HeadRow>
            <Corner>{t("Document")}</Corner>
            <Months>
              {months.map((month) => (
                <Month
                  key={`${month.year}-${month.month}`}
                  style={{ width: month.days * dayWidth }}
                >
                  <MonthLabel>
                    {new Date(month.year, month.month, 1).toLocaleDateString(
                      locale,
                      { month: "long", year: "numeric" }
                    )}
                  </MonthLabel>
                </Month>
              ))}
            </Months>
          </HeadRow>
          {dayNumbers.length > 0 && (
            <HeadRow>
              <Corner />
              <Days>
                {dayNumbers.map((day) => {
                  const weekday = weekdayOf(day);

                  // At the smaller scale only the Mondays have room.
                  const shown = scale === TimelineScale.Week || weekday === 1;
                  return (
                    <DayLabel
                      key={day}
                      style={{ width: dayWidth }}
                      $today={day === today}
                      $weekend={weekday === 0 || weekday === 6}
                    >
                      {shown ? new Date(dayOfNumber(day)).getUTCDate() : ""}
                    </DayLabel>
                  );
                })}
              </Days>
            </HeadRow>
          )}
          <Body onPointerDown={() => setSelected(null)}>
            {lines.map((line) => {
              if (line.kind === "group") {
                if (!groupBy) {
                  return null;
                }
                const { name, color: chipColor } = label(groupBy, line.key);

                return (
                  <GroupLane key={`group/${line.key}`}>
                    <GroupCell>
                      <GroupToggle
                        aria-expanded={!line.collapsed}
                        $collapsed={line.collapsed}
                        onClick={() => handleToggleGroup(line.key)}
                      >
                        <CollapsedIcon size={18} />
                        {chipColor ? (
                          <Chip $color={chipColor}>{name}</Chip>
                        ) : (
                          <span>{name}</span>
                        )}
                      </GroupToggle>
                      <GroupCount>{line.count}</GroupCount>
                      {canCreate && canSetDates && (
                        <Tooltip content={t("New document in this group")}>
                          <GroupAdd
                            aria-label={t("New document in {{ name }}", {
                              name,
                            })}
                            onClick={() =>
                              onCreate({
                                values: {
                                  [start.id]: dayOfNumber(today),
                                  ...groupDefaults(groupBy, line.key),
                                },
                              })
                            }
                          >
                            <PlusIcon size={18} />
                          </GroupAdd>
                        </Tooltip>
                      )}
                    </GroupCell>
                  </GroupLane>
                );
              }

              const { row, span } = line;
              const shown = draggedSpan(span, drag, row.id);
              const option = color?.options?.find(
                (item) => item.id === row.properties[color.id]
              );
              const changeable = canChange(row);
              const dragging = drag?.rowId === row.id && drag.moved;

              return (
                <Lane key={line.key} {...{ [rowAttribute]: row.id }}>
                  <TitleCell to={row.document.path} title={row.title}>
                    {row.title || t("Untitled")}
                  </TitleCell>
                  <Track
                    $dayWidth={dayWidth}
                    $weekStart={((8 - weekdayOf(range.start)) % 7) * dayWidth}
                    $weekend={
                      scale === TimelineScale.Quarter
                        ? null
                        : ((13 - weekdayOf(range.start)) % 7) * dayWidth
                    }
                  >
                    <Bar
                      role="button"
                      tabIndex={0}
                      aria-label={`${row.title || t("Untitled")}, ${describe(shown)}`}
                      title={`${row.title || t("Untitled")}\n${describe(shown)}`}
                      style={{
                        left: offsetOf(shown.start) + 2,
                        width: (shown.end - shown.start + 1) * dayWidth - 4,
                      }}
                      $color={option?.color}
                      $dragging={dragging}
                      $changeable={changeable}
                      $target={!!link && link.fromId !== row.id}
                      onPointerDown={(event) =>
                        handlePointerDown(event, row, "move")
                      }
                      onPointerMove={(event) => handlePointerMove(event, row)}
                      onPointerUp={() => handlePointerUp(row, span)}
                      onPointerCancel={() => setDrag(null)}
                      onPointerEnter={() => setActive(row.id)}
                      onPointerLeave={() => setActive(null)}
                      onFocus={() => setActive(row.id)}
                      onBlur={() => setActive(null)}
                      onKeyDown={(event) => handleKeyDown(event, row, span)}
                    >
                      <BarLabel>{row.title || t("Untitled")}</BarLabel>
                      {end && changeable && (
                        <Handle
                          aria-hidden
                          title={t("Drag to change the end date")}
                          onPointerDown={(event) =>
                            handlePointerDown(event, row, "end")
                          }
                          onPointerMove={(event) =>
                            handlePointerMove(event, row)
                          }
                          onPointerUp={(event) => {
                            event.stopPropagation();
                            handlePointerUp(row, span);
                          }}
                          onPointerCancel={() => setDrag(null)}
                        />
                      )}
                      {dependency && (
                        <Connector
                          aria-hidden
                          title={t(
                            "Drag to a document that waits for this one"
                          )}
                          $linking={link?.fromId === row.id}
                          onPointerDown={(event) => handleLinkStart(event, row)}
                          onPointerMove={handleLinkMove}
                          onPointerUp={handleLinkEnd}
                          onPointerCancel={() => setLink(null)}
                        />
                      )}
                    </Bar>
                  </Track>
                </Lane>
              );
            })}
            {dependency && (
              <Overlay
                ref={setOverlay}
                role="group"
                aria-label={t(
                  "Dependencies. Change them with the {{ name }} property of a document.",
                  dependency
                )}
                style={{ width: totalDays * dayWidth, height }}
              >
                <defs>
                  {arrowKinds.map((kind) => (
                    <marker
                      key={kind}
                      id={`${markerId}-${kind}`}
                      viewBox="0 0 8 8"
                      refX="7"
                      refY="4"
                      markerWidth="8"
                      markerHeight="8"
                      markerUnits="userSpaceOnUse"
                      orient="auto"
                    >
                      <path d="M 0 0 L 8 4 L 0 8 z" fill={arrowColors[kind]} />
                    </marker>
                  ))}
                </defs>
                {arrows.map(({ item, path, kind, title }) => (
                  <g key={`${item.from}>${item.to}`}>
                    <Arrow
                      d={path}
                      stroke={arrowColors[kind]}
                      strokeWidth={kind === "normal" ? 1.5 : 2}
                      markerEnd={`url(#${markerId}-${kind})`}
                    />
                    <ArrowTarget
                      d={path}
                      role="button"
                      tabIndex={0}
                      aria-label={title}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => setSelected(item)}
                      onFocus={() => setSelected(item)}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Delete" ||
                          event.key === "Backspace"
                        ) {
                          event.preventDefault();
                          handleRemoveDependency(item);
                        }
                        if (event.key === "Escape") {
                          setSelected(null);
                        }
                      }}
                    >
                      <title>{title}</title>
                    </ArrowTarget>
                  </g>
                ))}
                {linkFrom && link && (
                  <LinkLine
                    x1={linkFrom.x}
                    y1={linkFrom.y}
                    x2={link.x}
                    y2={link.y}
                    stroke={theme.accent}
                  />
                )}
              </Overlay>
            )}
            {selectedArrow && selectedArrow.removable && (
              <Tooltip content={t("Remove dependency")}>
                <RemoveButton
                  aria-label={t("Remove dependency")}
                  style={{
                    left: titleWidth + selectedArrow.middle.x - 10,
                    top: selectedArrow.middle.y - 10,
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => handleRemoveDependency(selectedArrow.item)}
                >
                  <CloseIcon size={16} />
                </RemoveButton>
              </Tooltip>
            )}
            <TodayLine
              aria-hidden
              style={{ left: titleWidth + offsetOf(today) + dayWidth / 2 }}
            />
          </Body>
        </Canvas>
      </Scroller>
      {dated.length === 0 && <Empty>{t("No document has a date yet.")}</Empty>}
      {dated.length > 0 && dated.length < rows.length && (
        <Note>
          {t("{{ count }} document has no date and is not on the timeline.", {
            count: rows.length - dated.length,
          })}
        </Note>
      )}
      {canCreate && canSetDates && (
        <NewRowButton
          onClick={() =>
            onCreate({ values: { [start.id]: dayOfNumber(today) } })
          }
        >
          <PlusIcon size={20} />
          {t("New")}
        </NewRowButton>
      )}
    </div>
  );
});

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
`;

const Legend = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: ${s("textSecondary")};
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Scales = styled.div`
  display: flex;
  padding: 2px;
  border-radius: 6px;
  background: ${s("backgroundSecondary")};
`;

const ScaleButton = styled(NudeButton)<{ $active: boolean }>`
  width: auto;
  height: 24px;
  padding: 0 10px;
  border-radius: 4px;
  background: ${(props) => (props.$active ? s("background") : "transparent")};
  box-shadow: ${(props) =>
    props.$active ? "0 1px 2px rgba(0, 0, 0, 0.12)" : "none"};
  color: ${(props) => (props.$active ? s("text") : s("textSecondary"))};
  font-size: 13px;
  font-weight: 500;
`;

const TodayButton = styled(NudeButton)`
  width: auto;
  height: 28px;
  padding: 0 10px;
  border: 1px solid ${s("divider")};
  border-radius: 6px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;

  &:hover {
    background: ${s("backgroundSecondary")};
  }
`;

const Scroller = styled.div`
  overflow-x: auto;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
`;

const Canvas = styled.div`
  position: relative;
  min-width: 100%;
`;

const HeadRow = styled.div`
  box-sizing: border-box;
  display: flex;
  height: ${headHeight}px;
  border-bottom: 1px solid ${s("divider")};
  background: ${s("background")};
`;

const Corner = styled.div`
  box-sizing: border-box;
  position: sticky;
  left: 0;
  z-index: 3;
  flex: 0 0 ${titleWidth}px;
  padding: 0 12px;
  border-inline-end: 1px solid ${s("divider")};
  background: ${s("background")};
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 500;
  line-height: 26px;
`;

const Months = styled.div`
  display: flex;
`;

const Month = styled.div`
  flex: none;
  border-inline-start: 1px solid ${s("divider")};

  &:first-child {
    border-inline-start: 0;
  }
`;

// The name of the month stays in sight while its days scroll by.
const MonthLabel = styled.span`
  position: sticky;
  left: ${titleWidth + 8}px;
  display: inline-block;
  padding: 0 8px;
  color: ${s("text")};
  font-size: 12px;
  font-weight: 600;
  line-height: 26px;
  text-transform: capitalize;
  white-space: nowrap;
`;

const Days = styled.div`
  display: flex;
`;

const DayLabel = styled.span<{ $today: boolean; $weekend: boolean }>`
  flex: none;
  color: ${(props) =>
    props.$today
      ? s("accent")
      : props.$weekend
        ? s("textTertiary")
        : s("textSecondary")};
  font-size: 11px;
  font-weight: ${(props) => (props.$today ? 700 : 400)};
  line-height: 26px;
  text-align: center;
`;

// The rows of the chart, below the header. The arrows are placed in it.
const Body = styled.div`
  position: relative;
`;

const Lane = styled.div`
  box-sizing: border-box;
  display: flex;
  height: ${rowHeight}px;
  border-bottom: 1px solid ${s("divider")};

  &:hover {
    background: ${s("backgroundSecondary")};
  }
`;

const TitleCell = styled(Link)`
  box-sizing: border-box;
  position: sticky;
  left: 0;
  z-index: 2;
  flex: 0 0 ${titleWidth}px;
  overflow: hidden;
  padding: 0 12px;
  border-inline-end: 1px solid ${s("divider")};
  background: ${s("background")};
  font-size: 14px;
  font-weight: 500;
  line-height: ${rowHeight}px;
  text-overflow: ellipsis;
  white-space: nowrap;

  && {
    color: ${s("text")};
  }

  &:hover {
    text-decoration: underline;
  }
`;

// A line at the start of every week, and a band over every weekend.
const Track = styled.div<{
  $dayWidth: number;
  $weekStart: number;
  $weekend: number | null;
}>`
  position: relative;
  flex: 1;
  background-image: linear-gradient(
      to right,
      ${s("divider")} 1px,
      transparent 1px
    )
    ${(props) =>
      props.$weekend === null
        ? ""
        : `, linear-gradient(to right, rgba(128, 128, 128, 0.07) ${
            props.$dayWidth * 2
          }px, transparent ${props.$dayWidth * 2}px)`};
  background-position: ${(props) =>
    `${props.$weekStart}px 0${
      props.$weekend === null ? "" : `, ${props.$weekend}px 0`
    }`};
  background-size: ${(props) => props.$dayWidth * 7}px 100%;
`;

const Bar = styled.div<{
  $color: string | undefined;
  $dragging: boolean;
  $changeable: boolean;
  $target: boolean;
}>`
  position: absolute;
  top: ${barTop}px;
  display: flex;
  align-items: center;
  min-width: 6px;
  height: ${barHeight}px;
  border-radius: 6px;
  background: ${(props) => props.$color ?? s("accent")};
  box-shadow: ${(props) =>
    props.$dragging ? "0 4px 12px rgba(0, 0, 0, 0.2)" : "none"};

  /* Dark text on a light bar, white text on a dark one. */
  color: ${(props) =>
    props.$color ? readableColor(props.$color, "#111319", "#fff") : "#fff"};
  outline: ${(props) =>
    props.$target ? `2px dashed ${props.theme.accent}` : "none"};
  outline-offset: 2px;
  cursor: ${(props) =>
    props.$dragging ? "grabbing" : props.$changeable ? "grab" : "pointer"};
  opacity: ${(props) => (props.$dragging ? 0.85 : 1)};
  touch-action: none;
  user-select: none;
  transition: box-shadow 100ms ease;

  &:focus-visible {
    outline: 2px solid ${s("accent")};
    outline-offset: 2px;
  }
`;

// A title that does not fit in its bar continues next to it.
const BarLabel = styled.span`
  position: sticky;
  left: ${titleWidth + 8}px;
  overflow: hidden;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Handle = styled.span`
  position: absolute;
  top: 0;
  right: 0;
  width: 8px;
  height: 100%;
  border-radius: 0 6px 6px 0;
  cursor: ew-resize;

  &:hover {
    background: rgba(0, 0, 0, 0.18);
  }
`;

// A dot past the end of a bar, to draw a dependency from.
const Connector = styled.span<{ $linking: boolean }>`
  position: absolute;
  top: 50%;
  right: -16px;
  width: 10px;
  height: 10px;
  margin-top: -5px;
  border: 2px solid ${s("accent")};
  border-radius: 50%;
  background: ${s("background")};
  cursor: crosshair;
  opacity: ${(props) => (props.$linking ? 1 : 0)};
  transition: opacity 100ms ease;

  ${Bar}:hover > &,
  ${Bar}:focus-visible > & {
    opacity: 1;
  }

  /* The dot can be reached from the bar without leaving it. */
  &::before {
    content: "";
    position: absolute;
    inset: -6px -6px -6px -10px;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const GroupLane = styled.div`
  box-sizing: border-box;
  display: flex;
  height: ${groupHeight}px;
  border-bottom: 1px solid ${s("divider")};
  background: ${s("backgroundSecondary")};
`;

// The heading stays in sight while the chart scrolls sideways.
const GroupCell = styled.div`
  position: sticky;
  left: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 420px;
  padding: 0 8px;
  background: ${s("backgroundSecondary")};
`;

const GroupToggle = styled(NudeButton)<{ $collapsed: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  width: auto;
  min-width: 0;
  height: 26px;
  padding-inline-end: 6px;
  border-radius: 4px;
  color: ${s("text")};
  font-size: 13px;
  font-weight: 600;

  > svg {
    flex-shrink: 0;
    color: ${s("textTertiary")};
    transform: rotate(${(props) => (props.$collapsed ? "-90deg" : "0deg")});
    transition: transform 150ms ease-out;
  }

  [dir="rtl"] & > svg {
    transform: rotate(${(props) => (props.$collapsed ? "90deg" : "0deg")});
  }

  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover {
    background: ${s("listItemHoverBackground")};
  }

  @media (prefers-reduced-motion: reduce) {
    > svg {
      transition: none;
    }
  }
`;

const GroupCount = styled.span`
  color: ${s("textTertiary")};
  font-size: 13px;
`;

const GroupAdd = styled(NudeButton)`
  width: 24px;
  height: 24px;
  border-radius: 4px;
  color: ${s("textTertiary")};

  &:hover {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;

// The arrows are drawn over the bars. Only the arrows take the pointer, so
// that the bars below them still can be dragged.
const Overlay = styled.svg`
  position: absolute;
  top: 0;
  left: ${titleWidth}px;
  z-index: 1;
  overflow: visible;
  pointer-events: none;
`;

const Arrow = styled.path`
  fill: none;
  transition: stroke 100ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

// A wide line that cannot be seen, so that an arrow is easy to click.
const ArrowTarget = styled.path`
  fill: none;
  stroke: transparent;
  stroke-width: 12px;
  cursor: pointer;
  pointer-events: stroke;
  outline: none;
`;

const LinkLine = styled.line`
  stroke-width: 2px;
  stroke-dasharray: 4 4;
`;

const RemoveButton = styled(NudeButton)`
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 1px solid ${s("divider")};
  border-radius: 50%;
  background: ${s("background")};
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
  color: ${s("textSecondary")};

  &:hover {
    color: ${s("danger")};
  }
`;

const TodayLine = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 1;
  width: 2px;
  margin-left: -1px;
  background: ${s("danger")};
  pointer-events: none;
`;

const Note = styled.div`
  padding: 8px 4px 0;
  color: ${s("textTertiary")};
  font-size: 13px;
`;
