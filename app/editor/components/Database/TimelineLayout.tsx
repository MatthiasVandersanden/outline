import { observer } from "mobx-react";
import { CollapsedIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyValues } from "@shared/types";
import { PropertyType, TimelineScale } from "@shared/types";
import type { TimelineDependency, TimelineSpan } from "@shared/utils/timeline";
import {
  createsDependencyCycle,
  dayOfNumber,
  timelineDayWidth,
  timelineMonths,
  todayNumber,
  weekdayOf,
} from "@shared/utils/timeline";
import NudeButton from "~/components/NudeButton";
import { Chip } from "~/components/Properties/PropertyValueEditor";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import { DependencyOverlay } from "./DependencyOverlay";
import { groupDefaults, useGroupLabel } from "./Groups";
import { Empty, NewRowButton } from "./Layouts";
import { TimelineRow } from "./TimelineRow";
import type { BarDrag } from "./timelineView";
import {
  barPoint,
  edgeScrollSpeed,
  groupHeight,
  headHeight,
  rowAttribute,
  titleWidth,
  waitsFor,
} from "./timelineView";
import type { LayoutProps, Row } from "./types";
import { useTimelineLayout } from "./useTimelineLayout";

/** Shared, so that a timeline without collapsed groups keeps one list. */
const noneCollapsed: readonly string[] = [];

/**
 * Shows the rows as bars over time, from a start date to an optional end
 * date, like a Gantt chart. A bar can be dragged to another day, and its end
 * can be dragged to make it longer or shorter. The rows can be grouped, and
 * an arrow shows which row waits for which.
 *
 * Time runs from left to right in every language, so the chart itself is
 * laid out left to right. The titles follow the direction of their text.
 *
 * @param props the rows, the view and the handlers.
 * @returns the timeline.
 */
export const TimelineLayout = observer(function TimelineLayout_(
  props: LayoutProps
) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const locale = useUserLocale()?.replace("_", "-");
  const label = useGroupLabel();
  const { rows, definitions, view, canCreate, onCreate, onViewChange } = props;
  const [localScale, setLocalScale] = React.useState<TimelineScale>();
  const scale = localScale ?? view.scale ?? TimelineScale.Month;
  const [drag, setDrag] = React.useState<BarDrag | null>(null);
  const [linkFrom, setLinkFrom] = React.useState<string | null>(null);
  const [active, setActive] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<TimelineDependency | null>(
    null
  );
  const [collapsed, setCollapsed] =
    React.useState<readonly string[]>(noneCollapsed);
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
  const [overlay, setOverlay] = React.useState<SVGSVGElement | null>(null);
  const linkLine = React.useRef<SVGLineElement>(null);
  const today = todayNumber();
  const dayWidth = timelineDayWidth[scale];
  const untitled = t("Untitled");

  const {
    start,
    end,
    groupBy,
    color,
    dependency,
    spans,
    dated,
    rowsById,
    lines,
    tops,
    height,
    range,
    dependencies,
  } = useTimelineLayout(rows, definitions, view, collapsed, today);
  const rangeStart = range.start;
  const months = timelineMonths(range);
  const totalDays = range.end - range.start + 1;

  const colors = React.useMemo(
    () =>
      new Map(
        (color?.options ?? []).map((option) => [option.id, option.color])
      ),
    [color]
  );

  const scrollToDay = React.useCallback(
    (day: number) => {
      scroller?.scrollTo({
        left: Math.max((day - rangeStart) * dayWidth - 80, 0),
      });
    },
    [scroller, rangeStart, dayWidth]
  );

  // Open on today, and stay there when the scale changes.
  React.useLayoutEffect(() => {
    scrollToDay(today);
  }, [scrollToDay, today]);

  const handleCommit = React.useCallback(
    (row: Row, span: TimelineSpan) => {
      if (!start) {
        return;
      }
      const values: PropertyValues = { [start.id]: dayOfNumber(span.start) };
      if (end && (span.end !== span.start || row.properties[end.id])) {
        values[end.id] = dayOfNumber(span.end);
      }
      row.document.setProperties(values).catch(() => {
        toast.error(t("The property could not be saved."));
      });
    },
    [start, end, t]
  );

  const canEdit = React.useCallback(
    (row: Row) => !!policies.abilities(row.id).update && !row.document.isLocked,
    [policies]
  );

  const saveDependencies = React.useCallback(
    (row: Row, ids: string[]) => {
      if (!dependency) {
        return;
      }
      row.document.setProperty(dependency.id, ids).catch(() => {
        toast.error(t("The dependency could not be saved."));
      });
    },
    [dependency, t]
  );

  const handleRemoveDependency = React.useCallback(
    (item: TimelineDependency) => {
      const row = rowsById.get(item.to);
      setSelected(null);
      if (!row || !dependency || !canEdit(row)) {
        return;
      }
      saveDependencies(
        row,
        waitsFor(row, dependency).filter((id) => id !== item.from)
      );
    },
    [rowsById, dependency, canEdit, saveDependencies]
  );

  // Drawing a dependency moves a line with the pointer many times a second.
  // The line is moved directly, and the chart renders only when the drawing
  // starts and ends. What the handlers need of the last render is kept here,
  // so that the handlers stay the same and the rows do not render again.
  const link = React.useRef({
    fromId: "",
    origin: { x: 0, y: 0 },
    clientX: 0,
    clientY: 0,
    request: 0,
  });
  const latest = React.useRef({
    overlay,
    scroller,
    spans,
    tops,
    rangeStart,
    dayWidth,
    rowsById,
    dependencies,
    dependency,
    canEdit,
    saveDependencies,
    t,
  });

  React.useEffect(() => {
    latest.current = {
      overlay,
      scroller,
      spans,
      tops,
      rangeStart,
      dayWidth,
      rowsById,
      dependencies,
      dependency,
      canEdit,
      saveDependencies,
      t,
    };
  });

  const drawLink = React.useCallback(() => {
    const line = linkLine.current;
    const box = latest.current.overlay?.getBoundingClientRect();
    if (!line || !box) {
      return;
    }
    const { origin, clientX, clientY } = link.current;
    line.setAttribute("x1", String(origin.x));
    line.setAttribute("y1", String(origin.y));
    line.setAttribute("x2", String(clientX - box.left));
    line.setAttribute("y2", String(clientY - box.top));
  }, []);

  const stopLink = React.useCallback(() => {
    cancelAnimationFrame(link.current.request);
    link.current.request = 0;
    link.current.fromId = "";
    linkLine.current?.style.setProperty("display", "none");
    setLinkFrom(null);
  }, []);

  React.useEffect(() => stopLink, [stopLink]);

  const handleLinkStart = React.useCallback(
    (event: React.PointerEvent<HTMLElement>, rowId: string) => {
      const { spans: days, tops: places } = latest.current;
      const span = days.get(rowId);
      const top = places.get(rowId);
      if (event.button !== 0 || !span || top === undefined) {
        return;
      }
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      link.current.fromId = rowId;
      link.current.origin = barPoint(
        span,
        top,
        "end",
        latest.current.rangeStart,
        latest.current.dayWidth
      );
      link.current.clientX = event.clientX;
      link.current.clientY = event.clientY;
      drawLink();
      linkLine.current?.style.setProperty("display", "inline");
      setSelected(null);
      setLinkFrom(rowId);

      // Near the left or the right edge the chart scrolls, so that a bar
      // that is out of sight can be reached.
      const scroll = () => {
        const area = latest.current.scroller;
        if (area) {
          const box = area.getBoundingClientRect();
          const speed = edgeScrollSpeed(
            link.current.clientX,
            box.left + titleWidth,
            box.right
          );
          if (speed) {
            area.scrollLeft += speed;
            drawLink();
          }
        }
        link.current.request = requestAnimationFrame(scroll);
      };
      cancelAnimationFrame(link.current.request);
      link.current.request = requestAnimationFrame(scroll);
    },
    [drawLink]
  );

  const handleLinkMove = React.useCallback(
    (event: React.PointerEvent) => {
      if (!link.current.fromId) {
        return;
      }
      link.current.clientX = event.clientX;
      link.current.clientY = event.clientY;
      drawLink();
    },
    [drawLink]
  );

  const handleLinkEnd = React.useCallback(
    (event: React.PointerEvent) => {
      event.stopPropagation();
      const { fromId } = link.current;
      const current = latest.current;
      stopLink();
      if (!fromId || !current.dependency) {
        return;
      }

      // The pointer is captured by the dot, so the row under it is looked up.
      const targetId = window.document
        .elementsFromPoint(event.clientX, event.clientY)
        .map((element) =>
          element.closest(`[${rowAttribute}]`)?.getAttribute(rowAttribute)
        )
        .find((id) => !!id);
      const target = targetId ? current.rowsById.get(targetId) : undefined;
      if (!target || target.id === fromId) {
        return;
      }

      const existing = waitsFor(target, current.dependency);
      if (existing.includes(fromId)) {
        return;
      }
      if (!current.canEdit(target)) {
        toast.error(current.t("You cannot change that document."));
        return;
      }
      if (createsDependencyCycle(current.dependencies, fromId, target.id)) {
        toast.error(
          current.t(
            "These documents would wait for each other. Remove the other dependency first."
          )
        );
        return;
      }
      current.saveDependencies(target, [...existing, fromId]);
    },
    [stopLink]
  );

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
          {scales.map(([value, name]) => (
            <ScaleButton
              key={value}
              aria-pressed={scale === value}
              $active={scale === value}
              onClick={() => handleScale(value)}
            >
              {name}
            </ScaleButton>
          ))}
        </Scales>
        <Tooltip content={t("Scroll to today")}>
          <TodayButton onClick={() => scrollToDay(today)}>
            {t("Today")}
          </TodayButton>
        </Tooltip>
      </Header>
      <Scroller ref={setScroller} dir="ltr">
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
                          <span dir="auto">{name}</span>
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
              const option = color ? row.properties[color.id] : undefined;

              return (
                <TimelineRow
                  key={line.key}
                  row={row}
                  span={span}
                  title={row.title || untitled}
                  drag={drag?.rowId === row.id ? drag : null}
                  rangeStart={rangeStart}
                  dayWidth={dayWidth}
                  showsWeekends={scale !== TimelineScale.Quarter}
                  color={
                    typeof option === "string" ? colors.get(option) : undefined
                  }
                  canSetDates={canSetDates}
                  hasEnd={!!end}
                  linkable={!!dependency}
                  isLinkSource={linkFrom === row.id}
                  isLinkTarget={!!linkFrom && linkFrom !== row.id}
                  locale={locale}
                  onDrag={setDrag}
                  onCommit={handleCommit}
                  onActive={setActive}
                  onLinkStart={handleLinkStart}
                  onLinkMove={handleLinkMove}
                  onLinkEnd={handleLinkEnd}
                  onLinkCancel={stopLink}
                />
              );
            })}
            {dependency && (
              <DependencyOverlay
                dependencies={dependencies}
                rowsById={rowsById}
                spans={spans}
                tops={tops}
                drag={drag}
                rangeStart={rangeStart}
                dayWidth={dayWidth}
                width={totalDays * dayWidth}
                height={height}
                activeId={active}
                selected={selected}
                propertyName={dependency.name}
                untitled={untitled}
                onElement={setOverlay}
                lineRef={linkLine}
                onSelect={setSelected}
                onRemove={handleRemoveDependency}
              />
            )}
            <TodayLine
              aria-hidden
              style={{
                left:
                  titleWidth + (today - rangeStart) * dayWidth + dayWidth / 2,
              }}
            />
          </Body>
        </Canvas>
      </Scroller>
      {dated.length === 0 && <Empty>{t("No document has a date yet.")}</Empty>}
      {dated.length > 0 && dated.length < rows.length && (
        <Note>
          {t(
            "Documents without a date are not on the timeline. Documents without a date: {{ number }}.",
            { number: rows.length - dated.length }
          )}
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
