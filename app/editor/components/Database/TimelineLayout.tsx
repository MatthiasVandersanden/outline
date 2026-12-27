import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useHistory } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { PropertyType } from "@shared/types";
import type { TimelineSpan } from "@shared/utils/timeline";
import {
  TimelineScale,
  dayOfNumber,
  timelineDayWidth,
  timelineMonths,
  timelineRange,
  timelineSpan,
  todayNumber,
  weekdayOf,
} from "@shared/utils/timeline";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import { calendarProperty } from "./CalendarLayout";
import { Empty, NewRowButton } from "./Layouts";
import type { LayoutProps, Row } from "./types";

/** The width of the column with the titles, in pixels. */
const titleWidth = 220;

/** The height of one row, in pixels. */
const rowHeight = 38;

/** How far the pointer moves before a press on a bar becomes a drag. */
const dragThreshold = 4;

/** What a drag of a bar changes. */
type DragMode = "move" | "end";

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

/** The properties that place a row on a timeline. */
interface TimelineProperties {
  /** The property with the first day of a row. */
  start: PropertyDefinition | undefined;
  /** The property with the last day of a row, if the view has one. */
  end: PropertyDefinition | undefined;
  /** The select property that gives the bars their color, if any. */
  color: PropertyDefinition | undefined;
}

/**
 * The properties that a timeline view uses: the start that the view names
 * or else the first date property, and the optional end and color.
 *
 * @param definitions the properties of the database.
 * @param view the ids that the view names.
 * @returns the properties.
 */
export function timelineProperties(
  definitions: PropertyDefinition[],
  view: { dateProperty?: string; endDateProperty?: string; groupBy?: string }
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
      (item) => item.id === view.groupBy && item.type === PropertyType.Select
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

/**
 * Shows the rows as bars over time, from a start date to an optional end
 * date, like a Gantt chart. A bar can be dragged to another day, and its end
 * can be dragged to make it longer or shorter.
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
  const { rows, definitions, view, canCreate, onCreate } = props;
  const { start, end, color } = timelineProperties(definitions, view);
  const [scale, setScale] = React.useState(TimelineScale.Month);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
  const today = todayNumber();
  const dayWidth = timelineDayWidth[scale];

  const bars: { row: Row; span: TimelineSpan }[] = [];
  for (const row of rows) {
    const span = start
      ? timelineSpan(
          row.properties[start.id],
          end ? row.properties[end.id] : undefined
        )
      : undefined;
    if (span) {
      bars.push({ row, span });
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
  const canChange = (row: Row) =>
    canSetDates &&
    !!policies.abilities(row.id).update &&
    !row.document.isLocked;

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
              onClick={() => setScale(value)}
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
          {bars.map(({ row, span }) => {
            const shown = draggedSpan(span, drag, row.id);
            const option = color?.options?.find(
              (item) => item.id === row.properties[color.id]
            );
            const changeable = canChange(row);
            const dragging = drag?.rowId === row.id && drag.moved;

            return (
              <Lane key={row.id}>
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
                    onPointerDown={(event) =>
                      handlePointerDown(event, row, "move")
                    }
                    onPointerMove={(event) => handlePointerMove(event, row)}
                    onPointerUp={() => handlePointerUp(row, span)}
                    onPointerCancel={() => setDrag(null)}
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
                        onPointerMove={(event) => handlePointerMove(event, row)}
                        onPointerUp={(event) => {
                          event.stopPropagation();
                          handlePointerUp(row, span);
                        }}
                        onPointerCancel={() => setDrag(null)}
                      />
                    )}
                  </Bar>
                </Track>
              </Lane>
            );
          })}
          <TodayLine
            aria-hidden
            style={{ left: titleWidth + offsetOf(today) + dayWidth / 2 }}
          />
        </Canvas>
      </Scroller>
      {bars.length === 0 && <Empty>{t("No document has a date yet.")}</Empty>}
      {bars.length > 0 && bars.length < rows.length && (
        <Note>
          {t("{{ count }} document has no date and is not on the timeline.", {
            count: rows.length - bars.length,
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
  display: flex;
  height: 26px;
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

const Lane = styled.div`
  display: flex;
  height: ${rowHeight}px;
  border-bottom: 1px solid ${s("divider")};

  &:last-of-type {
    border-bottom: 0;
  }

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
}>`
  position: absolute;
  top: 6px;
  display: flex;
  align-items: center;
  min-width: 6px;
  height: ${rowHeight - 13}px;
  border-radius: 6px;
  background: ${(props) => props.$color ?? s("accent")};
  box-shadow: ${(props) =>
    props.$dragging ? "0 4px 12px rgba(0, 0, 0, 0.2)" : "none"};
  color: #fff;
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

const TodayLine = styled.div`
  position: absolute;
  top: 26px;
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
