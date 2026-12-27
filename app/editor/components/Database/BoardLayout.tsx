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
  rowEnter,
} from "./Layouts";
import type { LayoutProps, Row } from "./types";

/** The data that a dragged card carries: the row and the column it leaves. */
const dragType = "application/x-outline-database-card";

/** The card that is being dragged. */
interface DraggedCard {
  /** The row of the card. */
  row: Row;
  /** The key of the column that the card leaves. */
  fromKey: string;
}

/**
 * The rows of a column with the dragged row where it lands, which is where
 * the order of the view puts it.
 *
 * @param columnRows the rows of the column.
 * @param allRows the rows of the board, in the order of the view.
 * @param dragged the row that is dragged over the column.
 * @returns the rows of the column and the dragged row, in order.
 */
function rowsWithPreview(columnRows: Row[], allRows: Row[], dragged: Row) {
  const position = allRows.indexOf(dragged);
  const index = columnRows.findIndex((row) => allRows.indexOf(row) > position);

  return index === -1
    ? [...columnRows, dragged]
    : [...columnRows.slice(0, index), dragged, ...columnRows.slice(index)];
}

interface LaneProps {
  /** The property that gives the columns. */
  property: PropertyDefinition;
  /** The rows of the lane. */
  rows: Row[];
  /** The values that put a new row in the lane, if the board has lanes. */
  defaults: PropertyValues;
  /** The layout of the board. */
  layout: LayoutProps;
}

/** One row of columns of a board. A board without sub-groups has one. */
const Lane = observer(function Lane_({
  property,
  rows,
  defaults,
  layout,
}: LaneProps) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const label = useGroupLabel();
  const { canCreate, onCreate } = layout;
  const [target, setTarget] = React.useState<string | null>(null);
  const [dragged, setDragged] = React.useState<DraggedCard | null>(null);
  const canMove = valueForGroup(property, "") !== undefined;

  const handleDrop = (event: React.DragEvent, group: RowGroup<Row>) => {
    event.preventDefault();
    setTarget(null);
    setDragged(null);

    const [rowId, fromKey] = event.dataTransfer.getData(dragType).split("\n");
    const row = rows.find((item) => item.id === rowId);
    if (!row || fromKey === group.key) {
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
        const preview =
          dragged && target === group.key && dragged.fromKey !== group.key
            ? dragged.row
            : undefined;
        const cards = preview
          ? rowsWithPreview(group.rows, rows, preview)
          : group.rows;

        return (
          <Column
            key={group.key}
            aria-label={name}
            $target={target === group.key}
            onDragOver={(event) => {
              if (canMove && event.dataTransfer.types.includes(dragType)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setTarget(group.key);
              }
            }}
            onDragLeave={(event) => {
              const { relatedTarget } = event;

              // Moving over a card inside the column is not leaving it.
              if (
                relatedTarget instanceof Node &&
                event.currentTarget.contains(relatedTarget)
              ) {
                return;
              }
              setTarget(null);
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
                  <DropPreview key="preview" aria-hidden>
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
                  $dragging={dragged?.row === row}
                  onDragEnd={() => {
                    setDragged(null);
                    setTarget(null);
                  }}
                  onDragStart={(event) => {
                    setDragged({ row, fromKey: group.key });
                    event.dataTransfer.setData(
                      dragType,
                      `${row.id}\n${group.key}`
                    );
                    event.dataTransfer.effectAllowed = "move";
                  }}
                >
                  <CardTitle to={row.document.path}>{row.title}</CardTitle>
                  <RowSummary row={row} layout={layout} exclude={property.id} />
                </BoardCard>
              );
            })}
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

/**
 * Shows the rows as cards in columns, one column for each value of a
 * property. Dragging a card to another column changes the value. A sub-group
 * splits the board into lanes.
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
      <Lane property={property} rows={rows} defaults={{}} layout={props} />
    );
  }

  return (
    <>
      {groupRows(rows, lanes).map((group) => (
        <section key={group.key}>
          <LaneHeading>{label(lanes, group.key).name}</LaneHeading>
          <Lane
            property={property}
            rows={group.rows}
            defaults={groupDefaults(lanes, group.key)}
            layout={props}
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
