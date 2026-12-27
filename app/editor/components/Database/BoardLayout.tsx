import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import type { RowGroup } from "@shared/utils/grouping";
import {
  groupRows,
  valueAfterMove,
  valueForGroup,
} from "@shared/utils/grouping";
import { Chip } from "~/components/Properties/PropertyValueEditor";
import useStores from "~/hooks/useStores";
import {
  categoryProperty,
  groupDefaults,
  groupDefinition,
  useGroupLabel,
} from "./Groups";
import {
  CardTitle,
  Empty,
  NewRowButton,
  RowSummary,
  newRowProps,
  rowEnter,
} from "./Layouts";
import { isInside, orderOf, rowsWithPreview } from "./board";
import type { LayoutProps, Row } from "./types";
import { initialRowCount, limitRows, rowCountStep } from "./viewDefaults";

/**
 * The data that a dragged card carries: the row, the column and the lane it
 * leaves.
 */
const dragType = "application/x-outline-database-card";

/** The key of the only lane of a board without sub-groups. */
const singleLane = "";

/** The card that is being dragged. */
interface DraggedCard {
  /** The row of the card. */
  row: Row;
  /** The key of the column that the card leaves. */
  fromKey: string;
  /** The key of the lane that the card is in. */
  laneKey: string;
}

/** The column that a card is dragged over. */
interface DropTarget {
  /** The key of the lane of the column. */
  laneKey: string;
  /** The key of the column. */
  columnKey: string;
}

interface LaneProps {
  /** The key of the lane. */
  laneKey: string;
  /** The property that gives the columns. */
  property: PropertyDefinition;
  /** The rows of the lane. */
  rows: Row[];
  /** The values that put a new row in the lane, if the board has lanes. */
  defaults: PropertyValues;
  /** The layout of the board. */
  layout: LayoutProps;
  /** The card that is dragged, in this lane or another. */
  dragged: DraggedCard | null;
  /** The key of the column of this lane that the card is dragged over. */
  targetKey: string | null;
  /** Called when a card starts or stops being dragged. */
  onDrag: (dragged: DraggedCard | null) => void;
  /** Called when the column that the card is dragged over changes. */
  onTarget: (target: DropTarget | null) => void;
}

/** One row of columns of a board. A board without sub-groups has one. */
const Lane = observer(function Lane_({
  laneKey,
  property,
  rows,
  defaults,
  layout,
  dragged,
  targetKey,
  onDrag,
  onTarget,
}: LaneProps) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const label = useGroupLabel();
  const { canCreate, onCreate } = layout;
  const canMove = valueForGroup(property, "") !== undefined;
  const order = React.useMemo(() => orderOf(rows), [rows]);

  // The number of cards that each column shows, raised by "Show more".
  const [limits, setLimits] = React.useState<Record<string, number>>({});

  // A card moves between the columns of its lane. Dropping it in another lane
  // would change two properties at once, which the board does not do.
  const accepts = canMove && dragged?.laneKey === laneKey;

  const handleDrop = (event: React.DragEvent, group: RowGroup<Row>) => {
    event.preventDefault();
    onTarget(null);
    onDrag(null);

    const [rowId, fromKey, fromLane] = event.dataTransfer
      .getData(dragType)
      .split("\n");
    const row = rows.find((item) => item.id === rowId);
    if (!row || fromLane !== laneKey || fromKey === group.key) {
      return;
    }
    const value = valueAfterMove(
      property,
      row.document.properties[property.id],
      fromKey,
      group.key
    );
    if (value === undefined) {
      return;
    }
    row.document.setProperty(property.id, value).catch(() => {
      toast.error(t("The property could not be saved."));
    });
  };

  return (
    <Columns>
      {groupRows(rows, property, true).map((group) => {
        const { name, color } = label(property, group.key);
        const isTarget = accepts && targetKey === group.key;
        const preview =
          dragged && isTarget && dragged.fromKey !== group.key
            ? dragged.row
            : undefined;
        const all = preview
          ? rowsWithPreview(group.rows, order, preview)
          : group.rows;
        const limit = limits[group.key] ?? initialRowCount;
        const { rows: cards, hiddenCount } = limitRows(all, limit);

        return (
          <Column
            key={group.key}
            aria-label={name}
            $target={isTarget}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(dragType)) {
                return;
              }
              if (!accepts) {
                // Not calling preventDefault refuses the drop, the effect
                // makes the cursor say so.
                event.dataTransfer.dropEffect = "none";
                return;
              }
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              if (targetKey !== group.key) {
                onTarget({ laneKey, columnKey: group.key });
              }
            }}
            onDragLeave={(event) => {
              const { relatedTarget, currentTarget } = event;

              // Moving over a card inside the column is not leaving it. Not
              // every browser says where the drag went, the position of the
              // pointer tells then.
              if (
                relatedTarget instanceof Node
                  ? currentTarget.contains(relatedTarget)
                  : isInside(
                      currentTarget.getBoundingClientRect(),
                      event.clientX,
                      event.clientY
                    )
              ) {
                return;
              }
              if (targetKey === group.key) {
                onTarget(null);
              }
            }}
            onDrop={(event) => handleDrop(event, group)}
          >
            <ColumnHeading>
              {color ? <Chip $color={color}>{name}</Chip> : <span>{name}</span>}
              <ColumnCount>{group.rows.length}</ColumnCount>
            </ColumnHeading>
            {cards.map((row) => {
              if (row === preview) {
                return (
                  <DropPreview key="preview" aria-hidden data-new="">
                    <PreviewTitle>{row.title}</PreviewTitle>
                  </DropPreview>
                );
              }

              const draggable =
                canMove &&
                !!policies.abilities(row.id).update &&
                !row.document.isLocked;

              return (
                <BoardCard
                  key={row.id}
                  draggable={draggable}
                  {...newRowProps(layout, row)}
                  $dragging={dragged?.row === row}
                  onDragEnd={() => {
                    onDrag(null);
                    onTarget(null);
                  }}
                  onDragStart={(event) => {
                    onDrag({ row, fromKey: group.key, laneKey });
                    event.dataTransfer.setData(
                      dragType,
                      `${row.id}\n${group.key}\n${laneKey}`
                    );
                    event.dataTransfer.effectAllowed = "move";
                  }}
                >
                  <CardTitle to={row.document.path}>{row.title}</CardTitle>
                  <RowSummary row={row} layout={layout} exclude={property.id} />
                </BoardCard>
              );
            })}
            {hiddenCount > 0 && (
              <NewRowButton
                onClick={() =>
                  setLimits({ ...limits, [group.key]: limit + rowCountStep })
                }
              >
                {t("Show more ({{ number }} not shown)", {
                  number: hiddenCount,
                })}
              </NewRowButton>
            )}
            {canCreate && (
              <NewRowButton
                onClick={() =>
                  onCreate({
                    values: {
                      ...defaults,
                      ...groupDefaults(property, group.key),
                    },
                  })
                }
              >
                <PlusIcon size={18} />
                {t("New")}
              </NewRowButton>
            )}
          </Column>
        );
      })}
    </Columns>
  );
});

/** Shared, so that the only lane of a board gets the same defaults each time. */
const noDefaults: PropertyValues = {};

/**
 * Shows the rows as cards in columns, one column for each value of a
 * property. Dragging a card to another column of its lane changes the value.
 * A sub-group splits the board into lanes.
 *
 * @param props the rows, the view and the handlers.
 * @returns the board.
 */
export const BoardLayout = observer(function BoardLayout_(props: LayoutProps) {
  const { t } = useTranslation();
  const label = useGroupLabel();
  const { rows, definitions, view } = props;
  const property = categoryProperty(definitions, view.groupBy);
  const lanes = groupDefinition(definitions, view.subGroupBy);

  // The dragged card is known to the whole board, so that every lane can tell
  // whether the card may be dropped in it.
  const [dragged, setDragged] = React.useState<DraggedCard | null>(null);
  const [target, setTarget] = React.useState<DropTarget | null>(null);

  if (!property) {
    return (
      <Empty>
        {t(
          "A board needs a property to make its columns from. Add a select property, or choose one under Group in the view settings."
        )}
      </Empty>
    );
  }
  if (!lanes || lanes.id === property.id) {
    return (
      <Lane
        laneKey={singleLane}
        property={property}
        rows={rows}
        defaults={noDefaults}
        layout={props}
        dragged={dragged}
        targetKey={target?.columnKey ?? null}
        onDrag={setDragged}
        onTarget={setTarget}
      />
    );
  }

  return (
    <>
      {groupRows(rows, lanes).map((group) => (
        <section key={group.key}>
          <LaneHeading>{label(lanes, group.key).name}</LaneHeading>
          <Lane
            laneKey={group.key}
            property={property}
            rows={group.rows}
            defaults={groupDefaults(lanes, group.key)}
            layout={props}
            dragged={dragged}
            targetKey={target?.laneKey === group.key ? target.columnKey : null}
            onDrag={setDragged}
            onTarget={setTarget}
          />
        </section>
      ))}
    </>
  );
});

const Columns = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 0 8px;
  overflow-x: auto;
`;

const Column = styled.section<{ $target: boolean }>`
  display: flex;
  flex: 0 0 260px;
  flex-direction: column;
  gap: 6px;
  min-height: 80px;
  padding: 6px;
  border-radius: 8px;
  background: ${(props) =>
    props.$target ? s("listItemHoverBackground") : s("backgroundSecondary")};
  transition: background 150ms ease;
`;

const ColumnHeading = styled.header`
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 0 4px;
  color: ${s("text")};
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
`;

const ColumnCount = styled.span`
  color: ${s("textTertiary")};
  font-size: 13px;
  font-weight: 400;
`;

const BoardCard = styled.article<{ $dragging: boolean }>`
  ${rowEnter}
  opacity: ${(props) => (props.$dragging ? 0.4 : 1)};
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 10px;
  padding: 8px 6px;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("background")};
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  font-size: 14px;
  transition:
    box-shadow 100ms ease,
    opacity 150ms ease;

  &:hover {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  /* The title has a line of its own, the values follow each other. */
  > a {
    flex: 1 0 100%;
  }

  &[draggable="true"] {
    cursor: grab;
  }
`;

// Shows where a dragged card lands when it is dropped on the column.
const DropPreview = styled.div`
  ${rowEnter}
  padding: 8px 6px;
  border: 1px dashed ${s("accent")};
  border-radius: 8px;
  background: ${s("background")};
  font-size: 14px;
  opacity: 0.7;
  pointer-events: none;
`;

const PreviewTitle = styled.span`
  display: block;
  overflow: hidden;
  color: ${s("textSecondary")};
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const LaneHeading = styled.h4`
  margin: 12px 0 2px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 600;
`;
