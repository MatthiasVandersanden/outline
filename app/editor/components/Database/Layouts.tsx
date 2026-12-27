import { observer } from "mobx-react";
import { OpenIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { PropertyType } from "@shared/types";
import { parseCover } from "@shared/utils/cover";
import { DocumentValidation } from "@shared/validations";
import Button from "~/components/Button";
import NudeButton from "~/components/NudeButton";
import {
  PropertyNew,
  PropertySettings,
} from "~/components/Properties/PropertySettings";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import {
  PropertyTypeIcon,
  rollupValueFor,
} from "~/components/Properties/propertyTypes";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import type { LayoutProps, Row } from "./types";

/** The most properties shown on a gallery card or a list row. */
const maxSummaryProperties = 4;

interface CellProps {
  /** The row of the cell. */
  row: Row;
  /** The property of the cell. */
  definition: PropertyDefinition;
  /** Whether the value cannot be changed here. */
  readOnly?: boolean;
  /** The collection, to add options from the cell, if the user may. */
  layout: Pick<LayoutProps, "collection" | "canManage">;
}

/** The value of one property of a row. */
const Cell = observer(function Cell_({
  row,
  definition,
  readOnly,
  layout,
}: CellProps) {
  const { t } = useTranslation();
  const { documents, policies } = useStores();
  const { document } = row;
  const canUpdate =
    !readOnly && !!policies.abilities(document.id).update && !document.isLocked;
  const hasOptions =
    definition.type === PropertyType.Select ||
    definition.type === PropertyType.MultiSelect;

  return (
    <PropertyValueEditor
      definition={definition}
      value={document.properties[definition.id]}
      readOnly={!canUpdate}
      placeholder=""
      alignNumbers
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
      rollupValue={rollupValueFor(definition, document.properties, documents)}
    />
  );
});

/** The title of a row in the table, editable for users that may. */
const TitleCell = observer(function TitleCell_({ row }: { row: Row }) {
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
    <TitleWrapper>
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
      <OpenLink to={document.path} aria-label={t("Open {{ title }}", row)}>
        <OpenIcon size={16} />
        {t("Open")}
      </OpenLink>
    </TitleWrapper>
  );
});

/**
 * Shows the rows as a table: one column for the title and one for each
 * property. Values are edited in place.
 *
 * @param props the rows, the columns and the handlers.
 * @returns the table.
 */
export const TableLayout = observer(function TableLayout_(props: LayoutProps) {
  const { rows, columns, collection, canManage, canCreate, onCreate } = props;
  const { t } = useTranslation();
  const [isAdding, setAdding] = React.useState(false);
  const template = [
    "minmax(240px, 2fr)",
    ...columns.map(() => "minmax(160px, 1fr)"),
    ...(canManage ? ["44px"] : []),
  ].join(" ");

  return (
    <Scroll>
      <Table role="table" style={{ gridTemplateColumns: template }}>
        <TableRow role="row">
          <HeaderCell role="columnheader">{t("Title")}</HeaderCell>
          {columns.map((definition) => (
            <HeaderCell role="columnheader" key={definition.id}>
              {canManage ? (
                <Popover>
                  <PopoverTrigger>
                    <HeaderButton
                      aria-label={t("Edit property {{ name }}", definition)}
                    >
                      <PropertyTypeIcon type={definition.type} size={16} />
                      <span>{definition.name}</span>
                    </HeaderButton>
                  </PopoverTrigger>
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
                <PopoverTrigger>
                  <HeaderButton aria-label={t("Add property")}>
                    <PlusIcon size={18} />
                  </HeaderButton>
                </PopoverTrigger>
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
        {rows.map((row) => (
          <TableRow role="row" key={row.id}>
            <TableCell role="cell">
              <TitleCell row={row} />
            </TableCell>
            {columns.map((definition) => (
              <TableCell role="cell" key={definition.id}>
                <Cell row={row} definition={definition} layout={props} />
              </TableCell>
            ))}
            {canManage && <TableCell role="cell" aria-hidden />}
          </TableRow>
        ))}
      </Table>
      {!rows.length && <EmptyState />}
      {canCreate && (
        <NewRow onClick={() => onCreate()}>
          <PlusIcon size={18} />
          {t("New")}
        </NewRow>
      )}
    </Scroll>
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
  const { rows, columns, canCreate, onCreate } = props;
  const { t } = useTranslation();
  const shown = columns.slice(0, maxSummaryProperties);

  return (
    <div>
      {rows.map((row) => (
        <ListRow key={row.id}>
          <ListTitle to={row.document.path}>{row.title}</ListTitle>
          <ListValues>
            {shown.map((definition) => (
              <ListValue key={definition.id} title={definition.name}>
                <Cell
                  row={row}
                  definition={definition}
                  layout={props}
                  readOnly
                />
              </ListValue>
            ))}
          </ListValues>
        </ListRow>
      ))}
      {!rows.length && <EmptyState />}
      {canCreate && (
        <NewRow onClick={() => onCreate()}>
          <PlusIcon size={18} />
          {t("New")}
        </NewRow>
      )}
    </div>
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
  const { rows, columns, canCreate, onCreate } = props;
  const { t } = useTranslation();
  const shown = columns.slice(0, maxSummaryProperties);

  return (
    <>
      <Gallery>
        {rows.map((row) => {
          const cover = parseCover(row.document.coverImage);

          return (
            <Card key={row.id}>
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
              </CardCover>
              <CardBody>
                <CardTitle to={row.document.path}>{row.title}</CardTitle>
                {shown.map((definition) => (
                  <ListValue key={definition.id} title={definition.name}>
                    <Cell
                      row={row}
                      definition={definition}
                      layout={props}
                      readOnly
                    />
                  </ListValue>
                ))}
              </CardBody>
            </Card>
          );
        })}
        {canCreate && (
          <NewCard onClick={() => onCreate()}>
            <PlusIcon size={18} />
            {t("New")}
          </NewCard>
        )}
      </Gallery>
      {!rows.length && !canCreate && <EmptyState />}
    </>
  );
});

/**
 * Shows a form that adds a row: a field for the title and one for each
 * property of the view.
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
  const fields = columns.filter((d) => d.type !== PropertyType.Rollup);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      return;
    }
    setSaving(true);
    try {
      await onCreate(title.trim(), values);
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

function EmptyState() {
  const { t } = useTranslation();
  return <Empty>{t("No documents to show.")}</Empty>;
}

const Empty = styled.div`
  padding: 16px 8px;
  color: ${s("textTertiary")};
  font-size: 14px;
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

const NewRow = styled(NudeButton)`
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

const ListValue = styled.div`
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
  height: 96px;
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

const CardTitle = styled(Link)`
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

const NewCard = styled(NudeButton)`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 100%;
  height: auto;
  min-height: 96px;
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
