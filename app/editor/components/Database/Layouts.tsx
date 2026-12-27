import { observer } from "mobx-react";
import { CollapsedIcon, OpenIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import styled, { css } from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { PropertyType } from "@shared/types";
import { parseCover } from "@shared/utils/cover";
import { isEditableType, isEmptyValue } from "@shared/utils/properties";
import { DocumentValidation } from "@shared/validations";
import Button from "~/components/Button";
import NudeButton from "~/components/NudeButton";
import { propertyValueOf } from "~/components/Properties/computed";
import {
  PropertyNew,
  PropertySettings,
} from "~/components/Properties/PropertySettings";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import { PropertyTypeIcon } from "~/components/Properties/propertyTypes";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";
import { fadeIn } from "~/styles/animations";
import { Groups } from "./Groups";
import { PagePreview } from "./PagePreview";
import type { PreviewBlock } from "./previewBlocks";
import { previewBlocks } from "./previewBlocks";
import type { LayoutProps, Row } from "./types";

/** The most properties shown on a card or a list row. */
const maxSummaryProperties = 4;

/** How deep the sub-items of a row can be opened. */
const maxSubItemDepth = 5;

interface CellProps {
  /** The row of the cell. */
  row: Row;
  /** The property of the cell. */
  definition: PropertyDefinition;
  /** Whether the value cannot be changed here. */
  readOnly?: boolean;
  /** Whether the value is in a table column, where numbers align to the end. */
  inColumn?: boolean;
  /** The collection and its properties, and whether options can be added. */
  layout: Pick<LayoutProps, "collection" | "canManage" | "definitions">;
}

/**
 * The value of one property of a row, edited in place by users that may.
 *
 * @param props the row, the property and the layout.
 * @returns the value.
 */
export const Cell = observer(function Cell_({
  row,
  definition,
  readOnly,
  inColumn,
  layout,
}: CellProps) {
  const { t } = useTranslation();
  const { documents, policies } = useStores();
  const { document } = row;
  const canUpdate =
    !readOnly &&
    isEditableType(definition.type) &&
    !!policies.abilities(document.id).update &&
    !document.isLocked;
  const hasOptions =
    definition.type === PropertyType.Select ||
    definition.type === PropertyType.MultiSelect;

  return (
    <PropertyValueEditor
      definition={definition}
      value={propertyValueOf(
        definition,
        document,
        layout.definitions,
        documents
      )}
      readOnly={!canUpdate}
      placeholder=""
      alignNumbers={inColumn}
      onChange={(value) => {
        document.setProperty(definition.id, value).catch(() => {
          toast.error(t("The property could not be saved."));
        });
      }}
      onCreateOption={
        layout.canManage && hasOptions
          ? (name) => layout.collection.addPropertyOption(definition.id, name)
          : undefined
      }
    />
  );
});

interface SummaryProps {
  /** The row. */
  row: Row;
  /** The layout that the row is shown in. */
  layout: Pick<
    LayoutProps,
    "columns" | "collection" | "canManage" | "definitions"
  >;
  /** The id of a property to leave out, for example the one grouped by. */
  exclude?: string;
}

/**
 * The first few properties of a row that have a value, read-only, for a
 * card or a list row.
 *
 * @param props the row and the layout.
 * @returns the values.
 */
export const RowSummary = observer(function RowSummary_({
  row,
  layout,
  exclude,
}: SummaryProps) {
  const shown = layout.columns
    .filter(
      (definition) =>
        definition.id !== exclude &&
        !isEmptyValue(row.properties[definition.id]) &&
        row.properties[definition.id] !== false
    )
    .slice(0, maxSummaryProperties);

  return (
    <>
      {shown.map((definition) => (
        <ListValue key={definition.id} title={definition.name}>
          <Cell row={row} definition={definition} layout={layout} readOnly />
        </ListValue>
      ))}
    </>
  );
});

interface TitleCellProps {
  /** The row. */
  row: Row;
  /** How deep the row is nested in the row that it is a sub-item of. */
  depth: number;
  /** Whether the sub-items are shown, undefined if the row has none. */
  expanded?: boolean;
  /** Shows or hides the sub-items. */
  onToggle?: () => void;
}

/** The title of a row in the table, editable for users that may. */
const TitleCell = observer(function TitleCell_({
  row,
  depth,
  expanded,
  onToggle,
}: TitleCellProps) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const { document } = row;
  const canUpdate =
    !!policies.abilities(document.id).update && !document.isLocked;
  const [draft, setDraft] = React.useState(document.title);
  const [isEditing, setEditing] = React.useState(false);

  React.useEffect(() => {
    if (!isEditing) {
      setDraft(document.title);
    }
  }, [document.title, isEditing]);

  const commit = () => {
    setEditing(false);
    const title = draft.trim();
    if (title === document.title) {
      return;
    }
    document.save({ title }).catch(() => {
      toast.error(t("The title could not be saved."));
      setDraft(document.title);
    });
  };

  return (
    <TitleWrapper style={{ paddingInlineStart: depth * 20 }}>
      {onToggle && (
        <Tooltip content={expanded ? t("Hide sub-items") : t("Show sub-items")}>
          <SubItemToggle
            onClick={onToggle}
            aria-expanded={!!expanded}
            aria-label={t("Sub-items of {{ title }}", row)}
            $expanded={!!expanded}
          >
            <CollapsedIcon size={18} />
          </SubItemToggle>
        </Tooltip>
      )}
      {canUpdate ? (
        <TitleInput
          type="text"
          aria-label={t("Title")}
          value={draft}
          placeholder={t("Untitled")}
          maxLength={DocumentValidation.maxTitleLength}
          onFocus={() => setEditing(true)}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <TitleLink to={document.path}>{document.displayTitle}</TitleLink>
      )}
      <Tooltip content={t("Open the document")}>
        <OpenLink to={document.path} aria-label={t("Open {{ title }}", row)}>
          <OpenIcon size={16} />
          {t("Open")}
        </OpenLink>
      </Tooltip>
    </TitleWrapper>
  );
});

interface TableRowsProps {
  /** The rows to show. */
  rows: Row[];
  /** How deep the rows are nested as sub-items. */
  depth: number;
  /** The layout of the table. */
  layout: LayoutProps;
}

/** The rows of a table, each followed by its sub-items when they are open. */
const TableRows = observer(function TableRows_({
  rows,
  depth,
  layout,
}: TableRowsProps) {
  const { documents } = useStores();
  const { columns, collection, canManage, view, childRows } = layout;
  const [expanded, setExpanded] = React.useState<readonly string[]>([]);
  const withSubItems = !!view.showSubItems && depth < maxSubItemDepth;

  const toggle = (id: string) => {
    if (expanded.includes(id)) {
      setExpanded(expanded.filter((item) => item !== id));
      return;
    }
    setExpanded([...expanded, id]);
    void documents
      .fetchPage({ parentDocumentId: id, collectionId: collection.id })
      .catch(() => undefined);
  };

  return (
    <>
      {rows.map((row) => {
        const hasSubItems =
          withSubItems && collection.getChildrenForDocument(row.id).length > 0;
        const isExpanded = hasSubItems && expanded.includes(row.id);

        return (
          <React.Fragment key={row.id}>
            <TableRow role="row">
              <TableCell role="cell" {...newRowProps(layout, row)}>
                <TitleCell
                  row={row}
                  depth={depth}
                  expanded={hasSubItems ? isExpanded : undefined}
                  onToggle={hasSubItems ? () => toggle(row.id) : undefined}
                />
              </TableCell>
              {columns.map((definition) => (
                <TableCell
                  role="cell"
                  key={definition.id}
                  {...newRowProps(layout, row)}
                >
                  <Cell
                    row={row}
                    definition={definition}
                    layout={layout}
                    inColumn
                  />
                </TableCell>
              ))}
              {canManage && (
                <TableCell
                  role="cell"
                  aria-hidden
                  {...newRowProps(layout, row)}
                />
              )}
            </TableRow>
            {isExpanded && (
              <TableRows
                rows={childRows(row.id)}
                depth={depth + 1}
                layout={layout}
              />
            )}
          </React.Fragment>
        );
      })}
    </>
  );
});

/**
 * Shows the rows as a table: one column for the title and one for each
 * property. Values are edited in place. A grouped view has one table for
 * each group.
 *
 * @param props the rows, the columns and the handlers.
 * @returns the table.
 */
export const TableLayout = observer(function TableLayout_(props: LayoutProps) {
  const { columns, collection, canManage, canCreate, onCreate } = props;
  const { t } = useTranslation();
  const [isAdding, setAdding] = React.useState(false);

  // Fixed widths keep the columns of the tables of all groups aligned.
  const template = [
    "280px",
    ...columns.map(() => "180px"),
    ...(canManage ? ["44px"] : []),
  ].join(" ");

  const header = (
    <TableRow role="row">
      <HeaderCell role="columnheader">{t("Title")}</HeaderCell>
      {columns.map((definition) => (
        <HeaderCell role="columnheader" key={definition.id}>
          {canManage ? (
            <Popover>
              <Tooltip content={t("Edit property")}>
                <PopoverTrigger>
                  <HeaderButton
                    aria-label={t("Edit property {{ name }}", definition)}
                  >
                    <PropertyTypeIcon type={definition.type} size={16} />
                    <span>{definition.name}</span>
                  </HeaderButton>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent
                aria-label={definition.name}
                width={280}
                side="bottom"
                align="start"
              >
                <PropertySettings
                  collection={collection}
                  definition={definition}
                />
              </PopoverContent>
            </Popover>
          ) : (
            <HeaderLabel>
              <PropertyTypeIcon type={definition.type} size={16} />
              <span>{definition.name}</span>
            </HeaderLabel>
          )}
        </HeaderCell>
      ))}
      {canManage && (
        <HeaderCell role="columnheader">
          <Popover open={isAdding} onOpenChange={setAdding}>
            <Tooltip content={t("Add property")}>
              <PopoverTrigger>
                <HeaderButton aria-label={t("Add property")}>
                  <PlusIcon size={18} />
                </HeaderButton>
              </PopoverTrigger>
            </Tooltip>
            <PopoverContent
              aria-label={t("Add property")}
              width={260}
              side="bottom"
              align="end"
            >
              <PropertyNew
                collection={collection}
                onAdd={() => setAdding(false)}
              />
            </PopoverContent>
          </Popover>
        </HeaderCell>
      )}
    </TableRow>
  );

  return (
    <Scroll>
      <Groups layout={props}>
        {(rows, defaults) => (
          <>
            <Table role="table" style={{ gridTemplateColumns: template }}>
              {header}
              <TableRows rows={rows} depth={0} layout={props} />
            </Table>
            {!rows.length && <EmptyState />}
            {canCreate && (
              <NewRowButton onClick={() => onCreate({ values: defaults })}>
                <PlusIcon size={18} />
                {t("New")}
              </NewRowButton>
            )}
          </>
        )}
      </Groups>
    </Scroll>
  );
});

interface ListRowsProps {
  /** The rows to show. */
  rows: Row[];
  /** How deep the rows are nested as sub-items. */
  depth: number;
  /** The layout of the list. */
  layout: LayoutProps;
}

/** The rows of a list, each followed by its sub-items. */
const ListRows = observer(function ListRows_({
  rows,
  depth,
  layout,
}: ListRowsProps) {
  const { view, childRows } = layout;
  const withSubItems = !!view.showSubItems && depth < maxSubItemDepth;

  return (
    <>
      {rows.map((row) => (
        <React.Fragment key={row.id}>
          <ListRow
            style={{ paddingInlineStart: 6 + depth * 20 }}
            {...newRowProps(layout, row)}
          >
            <ListTitle to={row.document.path}>{row.title}</ListTitle>
            <ListValues>
              <RowSummary row={row} layout={layout} />
            </ListValues>
          </ListRow>
          {withSubItems && (
            <ListRows
              rows={childRows(row.id)}
              depth={depth + 1}
              layout={layout}
            />
          )}
        </React.Fragment>
      ))}
    </>
  );
});

/**
 * Shows the rows as a list: the title of each document with a few of its
 * properties beside it.
 *
 * @param props the rows, the columns and the handlers.
 * @returns the list.
 */
export const ListLayout = observer(function ListLayout_(props: LayoutProps) {
  const { canCreate, onCreate } = props;
  const { t } = useTranslation();

  return (
    <Groups layout={props}>
      {(rows, defaults) => (
        <div>
          <ListRows rows={rows} depth={0} layout={props} />
          {!rows.length && <EmptyState />}
          {canCreate && (
            <NewRowButton onClick={() => onCreate({ values: defaults })}>
              <PlusIcon size={18} />
              {t("New")}
            </NewRowButton>
          )}
        </div>
      )}
    </Groups>
  );
});

/**
 * Shows the rows as cards: the cover of each document, its title and a few
 * of its properties.
 *
 * @param props the rows, the columns and the handlers.
 * @returns the grid of cards.
 */
export const GalleryLayout = observer(function GalleryLayout_(
  props: LayoutProps
) {
  const { canCreate, onCreate } = props;
  const { t } = useTranslation();

  // A row without a cover of its own shows a small rendering of its page.
  // When no row has either, the cards are shown without a cover area.
  const previews = new Map<string, PreviewBlock[]>();
  let hasCovers = false;

  for (const row of props.rows) {
    if (parseCover(row.document.coverImage)) {
      hasCovers = true;
      continue;
    }
    const blocks = previewBlocks(row.document.data);

    if (blocks.length) {
      previews.set(row.id, blocks);
      hasCovers = true;
    }
  }

  return (
    <Groups layout={props}>
      {(rows, defaults) => (
        <>
          <Gallery>
            {rows.map((row) => {
              const cover = parseCover(row.document.coverImage);
              const preview = previews.get(row.id);

              return (
                <Card key={row.id} {...newRowProps(props, row)}>
                  {hasCovers && (
                    <CardCover
                      to={row.document.path}
                      aria-label={t("Open {{ title }}", row)}
                      style={
                        cover?.type === "color"
                          ? { background: cover.color }
                          : undefined
                      }
                    >
                      {cover?.type === "image" && (
                        <img
                          src={cover.url}
                          alt=""
                          loading="lazy"
                          style={{
                            objectPosition: `center ${row.document.coverPosition ?? 50}%`,
                          }}
                        />
                      )}
                      {preview && <PagePreview blocks={preview} />}
                    </CardCover>
                  )}
                  <CardBody>
                    <CardTitle to={row.document.path}>{row.title}</CardTitle>
                    <RowSummary row={row} layout={props} />
                  </CardBody>
                </Card>
              );
            })}
            {canCreate && (
              <NewCard
                $compact={!hasCovers}
                onClick={() => onCreate({ values: defaults })}
              >
                <PlusIcon size={18} />
                {t("New")}
              </NewCard>
            )}
          </Gallery>
          {!rows.length && !canCreate && <EmptyState />}
        </>
      )}
    </Groups>
  );
});

/**
 * Shows a form that adds a row: a field for the title and one for each
 * property of the view that users can set.
 *
 * @param props the columns and the handler that adds the row.
 * @returns the form.
 */
export const FormLayout = observer(function FormLayout_(props: LayoutProps) {
  const { columns, collection, canManage, canCreate, onCreate } = props;
  const { t } = useTranslation();
  const [title, setTitle] = React.useState("");
  const [values, setValues] = React.useState<PropertyValues>({});
  const [isSaving, setSaving] = React.useState(false);
  const fields = columns.filter((d) => isEditableType(d.type));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      return;
    }
    setSaving(true);
    try {
      await onCreate({ title: title.trim(), values });
      setTitle("");
      setValues({});
      toast.success(t("Your response was added."));
    } finally {
      setSaving(false);
    }
  };

  if (!canCreate) {
    return <Empty>{t("You cannot add documents to this collection.")}</Empty>;
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormField>
        <FormLabel htmlFor={`form-title-${collection.id}`}>
          {t("Title")}
        </FormLabel>
        <FormInput
          id={`form-title-${collection.id}`}
          type="text"
          value={title}
          maxLength={DocumentValidation.maxTitleLength}
          required
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
      </FormField>
      {fields.map((definition) => (
        <FormField key={definition.id}>
          <FormLabel as="span">
            <PropertyTypeIcon type={definition.type} size={16} />
            {definition.name}
          </FormLabel>
          <FormValue>
            <PropertyValueEditor
              definition={definition}
              value={values[definition.id]}
              onChange={(value) =>
                setValues((current) => ({ ...current, [definition.id]: value }))
              }
              onCreateOption={
                canManage
                  ? (name) => collection.addPropertyOption(definition.id, name)
                  : undefined
              }
            />
          </FormValue>
        </FormField>
      ))}
      <div>
        <Button type="submit" disabled={!title.trim() || isSaving}>
          {t("Submit")}
        </Button>
      </div>
    </Form>
  );
});

/**
 * A note for a view that has no rows to show.
 *
 * @returns the note.
 */
export function EmptyState() {
  const { t } = useTranslation();
  return <Empty>{t("No documents to show.")}</Empty>;
}

/** Fades in a row, a card or an entry that is added to a view. */
export const rowEnter = css`
  &[data-new] {
    animation: ${fadeIn} 200ms ease;
  }

  @media (prefers-reduced-motion: reduce) {
    &[data-new] {
      animation: none;
    }
  }
`;

/**
 * The attribute that makes a row, a card or an entry fade in.
 *
 * @param layout the layout, which knows the rows that were just added.
 * @param row the row.
 * @returns the attribute for the element of the row.
 */
export const newRowProps = (layout: Pick<LayoutProps, "newRowIds">, row: Row) =>
  layout.newRowIds.has(row.id) ? newRow : notNewRow;

const newRow = { "data-new": "" };
const notNewRow = {};

/** A note inside a database view, for example that it has no rows. */
export const Empty = styled.div`
  padding: 16px 8px;
  color: ${s("textTertiary")};
  font-size: 14px;
`;

const SubItemToggle = styled(NudeButton)<{ $expanded: boolean }>`
  flex-shrink: 0;
  width: 20px;
  height: 24px;
  color: ${s("textTertiary")};

  svg {
    transform: rotate(${(props) => (props.$expanded ? "0deg" : "-90deg")});
    transition: transform 150ms ease-out;
  }

  [dir="rtl"] & svg {
    transform: rotate(${(props) => (props.$expanded ? "0deg" : "90deg")});
  }
`;

const Scroll = styled.div`
  overflow-x: auto;
`;

const Table = styled.div`
  display: grid;
  min-width: 100%;
  width: max-content;
  font-size: 14px;
`;

const TableRow = styled.div`
  display: contents;
`;

const HeaderCell = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  height: 34px;
  border-bottom: 1px solid ${s("divider")};
  color: ${s("textTertiary")};
  font-weight: 500;

  &:first-child {
    padding: 0 6px;
  }
`;

const HeaderLabel = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 0 6px;

  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const HeaderButton = styled(NudeButton)`
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 28px;
  padding: 0 6px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-align: start;

  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover,
  &[aria-expanded="true"] {
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }
`;

const TableCell = styled.div`
  ${rowEnter}
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 36px;
  padding: 3px 0;
  border-bottom: 1px solid ${s("divider")};

  > * {
    flex: 1;
    min-width: 0;
  }
`;

const OpenLink = styled(Link)`
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  padding: 2px 6px 2px 4px;
  border-radius: 4px;
  background: ${s("backgroundSecondary")};
  color: ${s("textSecondary")};
  font-size: 12px;
  font-weight: 500;
  opacity: 0;

  &:hover,
  &:focus-visible {
    color: ${s("text")};
    opacity: 1;
  }
`;

const TitleWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  padding-inline-end: 6px;

  &:hover ${OpenLink} {
    opacity: 1;
  }
`;

const TitleInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: 4px;
  outline: none;
  background: transparent;
  color: ${s("text")};
  font: inherit;
  font-weight: 500;
  text-overflow: ellipsis;

  &::placeholder {
    color: ${s("placeholder")};
  }

  &:hover {
    background: ${s("backgroundSecondary")};
  }

  &:focus {
    background: ${s("background")};
    box-shadow: inset 0 0 0 1px ${s("inputBorderFocused")};
  }
`;

const TitleLink = styled(Link)`
  flex: 1;
  min-width: 0;
  padding: 0 6px;

  && {
    color: ${s("text")};
  }

  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

/** The button under the rows of a view that adds a row. */
export const NewRowButton = styled(NudeButton)`
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  height: 34px;
  padding: 0 4px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  font-size: 14px;
  text-align: start;

  &:hover {
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }

  @media print {
    display: none;
  }
`;

const ListRow = styled.div`
  ${rowEnter}
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 38px;
  padding: 2px 6px;
  border-bottom: 1px solid ${s("divider")};
  font-size: 14px;
`;

const ListTitle = styled(Link)`
  flex: 1 1 40%;
  min-width: 120px;

  && {
    color: ${s("text")};
  }

  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

const ListValues = styled.div`
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
`;

/** One property value in the summary of a row or card. */
export const ListValue = styled.div`
  min-width: 0;
  max-width: 220px;
  color: ${s("textSecondary")};
  font-size: 13px;

  input {
    font-size: 13px;
  }

  &:empty {
    display: none;
  }
`;

const Gallery = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  padding-top: 8px;
`;

const Card = styled.div`
  ${rowEnter}
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("background")};
  overflow: hidden;
`;

const CardCover = styled(Link)`
  display: block;
  height: 120px;
  container-type: inline-size;
  border-bottom: 1px solid ${s("divider")};
  background: ${s("backgroundSecondary")};

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`;

const CardBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 6px 8px;
  font-size: 14px;
`;

/** The title of a row on a card, as a link to the document. */
export const CardTitle = styled(Link)`
  padding: 0 6px 2px;

  && {
    color: ${s("text")};
  }

  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

const NewCard = styled(NudeButton)<{ $compact: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 100%;
  height: auto;
  min-height: ${(props) => (props.$compact ? 40 : 96)}px;
  border: 1px dashed ${s("divider")};
  border-radius: 8px;
  color: ${s("textTertiary")};
  font-size: 14px;

  &:hover {
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }

  @media print {
    display: none;
  }
`;

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 480px;
  padding: 12px 2px 4px;
  font-size: 14px;
`;

const FormField = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const FormLabel = styled.label`
  display: flex;
  align-items: center;
  gap: 4px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;
`;

const FormInput = styled.input`
  height: 34px;
  padding: 0 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  outline: none;
  background: ${s("background")};
  color: ${s("text")};
  font: inherit;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }
`;

const FormValue = styled.div`
  min-height: 34px;
  padding: 2px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
`;
