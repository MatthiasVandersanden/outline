import { observer } from "mobx-react";
import { readableColor } from "polished";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useHistory } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { TimelineSpan } from "@shared/utils/timeline";
import { dayOfNumber, weekdayOf } from "@shared/utils/timeline";
import useStores from "~/hooks/useStores";
import type { BarDrag, DragMode } from "./timelineView";
import {
  barHeight,
  barTop,
  draggedSpan,
  rowAttribute,
  rowHeight,
  titleWidth,
} from "./timelineView";
import type { Row } from "./types";

/** How far the pointer moves before a press on a bar becomes a drag. */
const dragThreshold = 4;

/** A press on a bar that may become a drag. */
interface Gesture {
  /** Whether the whole bar moves, or only its end. */
  mode: DragMode;
  /** Where the pointer was pressed, in pixels from the left of the window. */
  originX: number;
  /** How many days the bar has been dragged. */
  days: number;
  /** Whether the pointer has moved far enough to count as a drag. */
  moved: boolean;
}

interface Props {
  /** The row. */
  row: Row;
  /** The days of the row. */
  span: TimelineSpan;
  /** The title of the row, or what stands in for an empty title. */
  title: string;
  /** The drag of the bar of this row, null while it is not dragged. */
  drag: BarDrag | null;
  /** The first day of the chart. */
  rangeStart: number;
  /** The width of a day in pixels. */
  dayWidth: number;
  /** Whether the chart shades the weekends. */
  showsWeekends: boolean;
  /** The color of the bar, if it is not the default. */
  color: string | undefined;
  /** Whether the dates of rows can be changed at all. */
  canSetDates: boolean;
  /** Whether the bars have an end that can be dragged. */
  hasEnd: boolean;
  /** Whether a dependency can be drawn from the bar. */
  linkable: boolean;
  /** Whether a dependency is being drawn from this bar. */
  isLinkSource: boolean;
  /** Whether a dependency is being drawn from another bar. */
  isLinkTarget: boolean;
  /** The locale to write dates in. */
  locale: string | undefined;
  /** Called when the bar is dragged further, and with null when it stops. */
  onDrag: (drag: BarDrag | null) => void;
  /** Called with the new days of the row when it is changed. */
  onCommit: (row: Row, span: TimelineSpan) => void;
  /** Called with the id of the row when it is pointed at, and null after. */
  onActive: (rowId: string | null) => void;
  /** Called when a dependency starts to be drawn from the bar. */
  onLinkStart: (event: React.PointerEvent<HTMLElement>, rowId: string) => void;
  /** Called when the pointer moves while a dependency is drawn. */
  onLinkMove: (event: React.PointerEvent) => void;
  /** Called when the pointer is released while a dependency is drawn. */
  onLinkEnd: (event: React.PointerEvent) => void;
  /** Called when drawing a dependency is interrupted. */
  onLinkCancel: () => void;
}

/**
 * One row of a timeline: the title of the document and its bar. The bar can
 * be dragged to other days, its end can be dragged to make it longer or
 * shorter, and a dependency can be drawn from the dot at its end. The row
 * only renders again when something about it changes.
 *
 * @param props the row, how the chart is drawn and the handlers.
 * @returns the row.
 */
export const TimelineRow = observer(function TimelineRow_({
  row,
  span,
  title,
  drag,
  rangeStart,
  dayWidth,
  showsWeekends,
  color,
  canSetDates,
  hasEnd,
  linkable,
  isLinkSource,
  isLinkTarget,
  locale,
  onDrag,
  onCommit,
  onActive,
  onLinkStart,
  onLinkMove,
  onLinkEnd,
  onLinkCancel,
}: Props) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const history = useHistory();
  const gesture = React.useRef<Gesture | null>(null);
  const { id } = row;
  const changeable =
    canSetDates && !!policies.abilities(id).update && !row.document.isLocked;
  const shown = draggedSpan(span, drag, id);

  const formatDay = (day: number) =>
    new Date(`${dayOfNumber(day)}T00:00:00`).toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const days =
    shown.end > shown.start
      ? `${formatDay(shown.start)} – ${formatDay(shown.end)}`
      : formatDay(shown.start);

  const handleDown = (
    event: React.PointerEvent<HTMLElement>,
    mode: DragMode
  ) => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { mode, originX: event.clientX, days: 0, moved: false };
  };

  // The handle and the dot are inside the bar, so the bar gets their moves
  // and releases too.
  const handleMove = (event: React.PointerEvent) => {
    const current = gesture.current;
    if (!current) {
      return;
    }
    const distance = event.clientX - current.originX;
    if (!current.moved && Math.abs(distance) <= dragThreshold) {
      return;
    }
    const moved = changeable ? Math.round(distance / dayWidth) : 0;
    if (moved !== current.days || !current.moved) {
      current.moved = true;
      current.days = moved;
      onDrag({ rowId: id, mode: current.mode, days: moved });
    }
  };

  const handleUp = () => {
    const current = gesture.current;
    gesture.current = null;
    if (!current) {
      return;
    }
    onDrag(null);

    if (!current.moved) {
      // A press on the bar without a drag opens the document, like a link.
      // A press on the handle that resizes the bar does nothing.
      if (current.mode === "move") {
        history.push(row.document.path);
      }
      return;
    }
    if (current.days !== 0) {
      onCommit(
        row,
        draggedSpan(
          span,
          { rowId: id, mode: current.mode, days: current.days },
          id
        )
      );
    }
  };

  const handleCancel = () => {
    gesture.current = null;
    onDrag(null);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      // The space bar would scroll the page.
      event.preventDefault();
      history.push(row.document.path);
      return;
    }
    const step =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step || !changeable) {
      return;
    }
    event.preventDefault();
    onCommit(
      row,
      event.shiftKey && hasEnd
        ? { start: span.start, end: Math.max(span.start, span.end + step) }
        : { start: span.start + step, end: span.end + step }
    );
  };

  const handleEnter = () => onActive(id);
  const handleLeave = () => onActive(null);

  return (
    <Lane {...{ [rowAttribute]: id }}>
      <TitleCell to={row.document.path} title={row.title} dir="auto">
        {title}
      </TitleCell>
      <Track
        $dayWidth={dayWidth}
        $weekStart={((8 - weekdayOf(rangeStart)) % 7) * dayWidth}
        $weekend={
          showsWeekends ? ((13 - weekdayOf(rangeStart)) % 7) * dayWidth : null
        }
      >
        <Bar
          role="button"
          tabIndex={0}
          aria-label={`${title}, ${days}`}
          title={`${title}\n${days}`}
          style={{
            left: (shown.start - rangeStart) * dayWidth + 2,
            width: (shown.end - shown.start + 1) * dayWidth - 4,
          }}
          $color={color}
          $dragging={!!drag}
          $changeable={changeable}
          $target={isLinkTarget}
          onPointerDown={(event) => handleDown(event, "move")}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleCancel}
          onPointerEnter={handleEnter}
          onPointerLeave={handleLeave}
          onFocus={handleEnter}
          onBlur={handleLeave}
          onKeyDown={handleKeyDown}
        >
          <BarLabel dir="auto">{title}</BarLabel>
          {hasEnd && changeable && (
            <Handle
              aria-hidden
              title={t("Drag to change the end date.")}
              onPointerDown={(event) => handleDown(event, "end")}
            />
          )}
          {linkable && (
            <Connector
              aria-hidden
              title={t("Drag to a document that waits for this one.")}
              $linking={isLinkSource}
              onPointerDown={(event) => onLinkStart(event, id)}
              onPointerMove={onLinkMove}
              onPointerUp={onLinkEnd}
              onPointerCancel={onLinkCancel}
            />
          )}
        </Bar>
      </Track>
    </Lane>
  );
});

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
  border-right: 1px solid ${s("divider")};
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

  /* Without a pointer that hovers, the dot always shows. */
  @media (hover: none) {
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
