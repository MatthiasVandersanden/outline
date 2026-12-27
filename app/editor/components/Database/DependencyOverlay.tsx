import { observer } from "mobx-react";
import { CloseIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled, { useTheme } from "styled-components";
import { s } from "@shared/styles";
import type {
  TimelineDependency,
  TimelinePoint,
  TimelineSpan,
} from "@shared/utils/timeline";
import {
  dependencyPoints,
  isDependencyConflict,
  roundedPath,
} from "@shared/utils/timeline";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import type { BarDrag } from "./timelineView";
import { barPoint, draggedSpan, rowHeight, titleWidth } from "./timelineView";
import type { Row } from "./types";

/** The measures of the arrow of a dependency. */
const arrowOptions = { stub: 12, radius: 5, rowHeight };

/** How the arrow of a dependency is drawn. */
type ArrowKind = "normal" | "active" | "conflict";

const arrowKinds: ArrowKind[] = ["normal", "active", "conflict"];

/** The arrow of a dependency, placed on the chart. */
interface ArrowShape {
  /** The dependency. */
  item: TimelineDependency;
  /** The `d` attribute of the path. */
  path: string;
  /** Whether the dates of the two rows contradict the dependency. */
  conflict: boolean;
  /** The middle of the arrow, where the button to remove it goes. */
  middle: TimelinePoint;
}

interface ArrowProps {
  /** The dependency. */
  item: TimelineDependency;
  /** The `d` attribute of the path. */
  path: string;
  /** The color of the arrow. */
  color: string;
  /** Whether the arrow is drawn thicker. */
  strong: boolean;
  /** The reference to the marker at the end of the arrow. */
  marker: string;
  /** What the arrow stands for, in words. */
  title: string;
  /** Whether the user can remove the dependency. */
  removable: boolean;
  /** Called to select the dependency, and with null to stop selecting it. */
  onSelect: (item: TimelineDependency | null) => void;
  /** Called to remove the dependency. */
  onRemove: (item: TimelineDependency) => void;
}

// The line to the pointer is shown by the chart while a dependency is drawn.
const hidden = { display: "none" };

// Keeps a press on an arrow from reaching the chart, which clears the choice.
const stopPropagation = (event: React.SyntheticEvent) =>
  event.stopPropagation();

/** One arrow. It renders again only when its place or its look changes. */
const DependencyArrow = React.memo(function DependencyArrow_({
  item,
  path,
  color,
  strong,
  marker,
  title,
  removable,
  onSelect,
  onRemove,
}: ArrowProps) {
  const handleSelect = React.useCallback(
    () => onSelect(item),
    [item, onSelect]
  );
  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(item);
        return;
      }
      if (removable && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        onRemove(item);
        return;
      }
      if (event.key === "Escape") {
        onSelect(null);
      }
    },
    [item, removable, onSelect, onRemove]
  );

  return (
    <g>
      <Arrow
        d={path}
        stroke={color}
        strokeWidth={strong ? 2 : 1.5}
        markerEnd={marker}
      />
      <ArrowTarget
        d={path}
        role="button"
        tabIndex={0}
        aria-label={title}
        onPointerDown={stopPropagation}
        onClick={handleSelect}
        onFocus={handleSelect}
        onKeyDown={handleKeyDown}
      >
        <title>{title}</title>
      </ArrowTarget>
    </g>
  );
});

interface Props {
  /** Which row waits for which. */
  dependencies: TimelineDependency[];
  /** All rows, by their id. */
  rowsById: ReadonlyMap<string, Row>;
  /** The days of the rows that have a date, by the id of the row. */
  spans: ReadonlyMap<string, TimelineSpan>;
  /** The distance of each row from the top of the chart, by its id. */
  tops: ReadonlyMap<string, number>;
  /** The bar that is dragged, whose arrows follow it. */
  drag: BarDrag | null;
  /** The first day of the chart. */
  rangeStart: number;
  /** The width of a day in pixels. */
  dayWidth: number;
  /** The width of the days of the chart, in pixels. */
  width: number;
  /** The height of the rows of the chart, in pixels. */
  height: number;
  /** The id of the row that is pointed at, whose arrows stand out. */
  activeId: string | null;
  /** The dependency that is selected. */
  selected: TimelineDependency | null;
  /** The name of the property that holds the dependencies. */
  propertyName: string;
  /** What stands in for the title of a document without one. */
  untitled: string;
  /** Receives the drawing, which the positions of the pointer are read from. */
  onElement: (element: SVGSVGElement | null) => void;
  /** The line to the pointer while a dependency is drawn, moved by the chart. */
  lineRef: React.Ref<SVGLineElement>;
  /** Called to select a dependency, and with null to stop selecting one. */
  onSelect: (item: TimelineDependency | null) => void;
  /** Called to remove a dependency. */
  onRemove: (item: TimelineDependency) => void;
}

/**
 * The arrows of a timeline, drawn over its bars: one from each row to every
 * row that waits for it. An arrow can be selected, and removed by a user
 * that can change the row that waits.
 *
 * @param props the dependencies, where the rows are and the handlers.
 * @returns the drawing, and the button that removes the selected arrow.
 */
export const DependencyOverlay = observer(function DependencyOverlay_({
  dependencies,
  rowsById,
  spans,
  tops,
  drag,
  rangeStart,
  dayWidth,
  width,
  height,
  activeId,
  selected,
  propertyName,
  untitled,
  onElement,
  lineRef,
  onSelect,
  onRemove,
}: Props) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const theme = useTheme();
  const markerId = React.useId();
  const arrowColors: Record<ArrowKind, string> = {
    normal: theme.textTertiary,
    active: theme.accent,
    conflict: theme.danger,
  };

  // An arrow whose row is in a collapsed group has no place and is left out.
  const arrows = React.useMemo(() => {
    const shapes: ArrowShape[] = [];

    for (const item of dependencies) {
      const firstSpan = spans.get(item.from);
      const waitingSpan = spans.get(item.to);
      const firstTop = tops.get(item.from);
      const waitingTop = tops.get(item.to);
      if (
        !firstSpan ||
        !waitingSpan ||
        firstTop === undefined ||
        waitingTop === undefined
      ) {
        continue;
      }
      const first = draggedSpan(firstSpan, drag, item.from);
      const waiting = draggedSpan(waitingSpan, drag, item.to);
      const points = dependencyPoints(
        barPoint(first, firstTop, "end", rangeStart, dayWidth),
        barPoint(waiting, waitingTop, "start", rangeStart, dayWidth),
        arrowOptions
      );
      const middle = Math.floor(points.length / 2);

      shapes.push({
        item,
        path: roundedPath(points, arrowOptions.radius),
        conflict: isDependencyConflict(first, waiting),
        middle: {
          x: (points[middle - 1].x + points[middle].x) / 2,
          y: (points[middle - 1].y + points[middle].y) / 2,
        },
      });
    }
    return shapes;
  }, [dependencies, spans, tops, drag, rangeStart, dayWidth]);

  const isSelected = (item: TimelineDependency) =>
    selected?.from === item.from && selected?.to === item.to;
  const canRemove = (item: TimelineDependency) => {
    const waiting = rowsById.get(item.to);
    return (
      !!waiting &&
      !!policies.abilities(waiting.id).update &&
      !waiting.document.isLocked
    );
  };
  const selectedArrow = arrows.find((arrow) => isSelected(arrow.item));

  return (
    <>
      <Drawing
        ref={onElement}
        role="group"
        aria-label={t(
          "Dependencies. Change them with the {{ name }} property of a document.",
          { name: propertyName }
        )}
        style={{ width, height }}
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
        {arrows.map(({ item, path, conflict }) => {
          const kind: ArrowKind = conflict
            ? "conflict"
            : isSelected(item) || activeId === item.from || activeId === item.to
              ? "active"
              : "normal";
          const removable = canRemove(item);
          const names = {
            waiting: rowsById.get(item.to)?.title || untitled,
            first: rowsById.get(item.from)?.title || untitled,
          };

          return (
            <DependencyArrow
              key={`${item.from}>${item.to}`}
              item={item}
              path={path}
              color={arrowColors[kind]}
              strong={kind !== "normal"}
              marker={`url(#${markerId}-${kind})`}
              title={
                removable
                  ? t(
                      "{{ waiting }} waits for {{ first }}. Press Delete to remove this dependency.",
                      names
                    )
                  : t("{{ waiting }} waits for {{ first }}.", names)
              }
              removable={removable}
              onSelect={onSelect}
              onRemove={onRemove}
            />
          );
        })}
        <LinkLine ref={lineRef} stroke={theme.accent} style={hidden} />
      </Drawing>
      {selectedArrow && canRemove(selectedArrow.item) && (
        <Tooltip content={t("Remove dependency")}>
          <RemoveButton
            aria-label={t("Remove dependency")}
            style={{
              left: titleWidth + selectedArrow.middle.x - 10,
              top: selectedArrow.middle.y - 10,
            }}
            onPointerDown={stopPropagation}
            onClick={() => onRemove(selectedArrow.item)}
          >
            <CloseIcon size={16} />
          </RemoveButton>
        </Tooltip>
      )}
    </>
  );
});

// The arrows are drawn over the bars. Only the arrows take the pointer, so
// that the bars below them still can be dragged.
const Drawing = styled.svg`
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
