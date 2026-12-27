import { CloseIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type {
  DatabaseView,
  PropertyDefinition,
  ViewFilter,
  ViewSort,
} from "@shared/types";
import { DatabaseViewType, FilterOperator, PropertyType } from "@shared/types";
import { DatabaseScope } from "@shared/utils/database";
import {
  filterOperators,
  operatorTakesValue,
  titlePropertyId,
  updatedAtPropertyId,
} from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import Button from "~/components/Button";
import NudeButton from "~/components/NudeButton";
import { PropertyNew } from "~/components/Properties/PropertySettings";
import { PropertyTypeIcon } from "~/components/Properties/propertyTypes";
import Text from "~/components/Text";

/** A value that a filter can compare with, and how to show it. */
export interface Choice {
  /** The stored value. */
  value: string;
  /** The text shown to the user. */
  label: string;
}

/**
 * The names of the layouts of a database view.
 *
 * @returns the translated name of each layout.
 */
export function useViewTypeNames(): Record<DatabaseViewType, string> {
  const { t } = useTranslation();

  return React.useMemo(
    () => ({
      [DatabaseViewType.Table]: t("Table"),
      [DatabaseViewType.List]: t("List"),
      [DatabaseViewType.Gallery]: t("Gallery"),
      [DatabaseViewType.Form]: t("Form"),
    }),
    [t]
  );
}

function useOperatorNames(): Record<FilterOperator, string> {
  const { t } = useTranslation();

  return React.useMemo(
    () => ({
      [FilterOperator.Contains]: t("contains"),
      [FilterOperator.NotContains]: t("does not contain"),
      [FilterOperator.Is]: t("is"),
      [FilterOperator.IsNot]: t("is not"),
      [FilterOperator.IsEmpty]: t("is empty"),
      [FilterOperator.IsNotEmpty]: t("is not empty"),
      [FilterOperator.GreaterThan]: t("is greater than"),
      [FilterOperator.LessThan]: t("is less than"),
      [FilterOperator.Before]: t("is before"),
      [FilterOperator.After]: t("is after"),
      [FilterOperator.Checked]: t("is checked"),
      [FilterOperator.Unchecked]: t("is not checked"),
    }),
    [t]
  );
}

interface FiltersProps {
  /** The filters of the view. */
  filters: ViewFilter[];
  /** The properties of the database. */
  definitions: PropertyDefinition[];
  /** The values to choose from for a property, if it has a fixed set. */
  choicesFor: (definition: PropertyDefinition) => Choice[] | undefined;
  /** Called with the changed filters. */
  onChange: (filters: ViewFilter[]) => void;
}

/**
 * Edits the filters of a database view. Rows must match every filter.
 *
 * @param props the filters, the properties and the change handler.
 * @returns the filter editor.
 */
export function FiltersEditor({
  filters,
  definitions,
  choicesFor,
  onChange,
}: FiltersProps) {
  const { t } = useTranslation();
  const operatorNames = useOperatorNames();
  const byId = new Map(definitions.map((d) => [d.id, d]));

  const change = (index: number, patch: Partial<ViewFilter>) =>
    onChange(
      filters.map((filter, i) =>
        i === index ? { ...filter, ...patch } : filter
      )
    );

  return (
    <Panel>
      {!filters.length && (
        <Text type="tertiary" size="small">
          {t("Show only the documents that match every filter.")}
        </Text>
      )}
      {filters.map((filter, index) => {
        const definition = byId.get(filter.propertyId);
        const operators = filterOperators(definition?.type);
        const choices = definition ? choicesFor(definition) : undefined;

        return (
          <ControlRow key={index}>
            <Select
              aria-label={t("Property")}
              value={filter.propertyId}
              onChange={(event) => {
                const propertyId = event.currentTarget.value;
                change(index, {
                  propertyId,
                  operator: filterOperators(byId.get(propertyId)?.type)[0],
                  value: "",
                });
              }}
            >
              <option value={titlePropertyId}>{t("Title")}</option>
              {definitions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t("Condition")}
              value={filter.operator}
              onChange={(event) => {
                const operator = operators.find(
                  (item) => item === event.currentTarget.value
                );
                if (operator) {
                  change(index, { operator });
                }
              }}
            >
              {operators.map((operator) => (
                <option key={operator} value={operator}>
                  {operatorNames[operator]}
                </option>
              ))}
            </Select>
            {operatorTakesValue(filter.operator) &&
              (choices ? (
                <Select
                  aria-label={t("Value")}
                  value={filter.value ?? ""}
                  onChange={(event) =>
                    change(index, { value: event.currentTarget.value })
                  }
                >
                  <option value="">{t("Choose…")}</option>
                  {choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  type={
                    definition?.type === PropertyType.Date ? "date" : "text"
                  }
                  inputMode={
                    definition?.type === PropertyType.Number
                      ? "decimal"
                      : "text"
                  }
                  aria-label={t("Value")}
                  placeholder={t("Value")}
                  value={filter.value ?? ""}
                  maxLength={PropertyValidation.maxNameLength}
                  onChange={(event) =>
                    change(index, { value: event.currentTarget.value })
                  }
                />
              ))}
            <RemoveButton
              aria-label={t("Remove filter")}
              onClick={() => onChange(filters.filter((_, i) => i !== index))}
            >
              <CloseIcon size={16} />
            </RemoveButton>
          </ControlRow>
        );
      })}
      <AddButton
        onClick={() =>
          onChange([
            ...filters,
            {
              propertyId: titlePropertyId,
              operator: FilterOperator.Contains,
              value: "",
            },
          ])
        }
      >
        <PlusIcon size={18} />
        {t("Add filter")}
      </AddButton>
    </Panel>
  );
}

interface SortsProps {
  /** The sort levels of the view. */
  sorts: ViewSort[];
  /** The properties of the database. */
  definitions: PropertyDefinition[];
  /** Called with the changed sort levels. */
  onChange: (sorts: ViewSort[]) => void;
}

/**
 * Edits the sort levels of a database view, most important first.
 *
 * @param props the sort levels, the properties and the change handler.
 * @returns the sort editor.
 */
export function SortsEditor({ sorts, definitions, onChange }: SortsProps) {
  const { t } = useTranslation();

  const change = (index: number, patch: Partial<ViewSort>) =>
    onChange(
      sorts.map((sort, i) => (i === index ? { ...sort, ...patch } : sort))
    );

  return (
    <Panel>
      {!sorts.length && (
        <Text type="tertiary" size="small">
          {t("Documents are in the order of the sidebar until you add a sort.")}
        </Text>
      )}
      {sorts.map((sort, index) => (
        <ControlRow key={index}>
          <Select
            aria-label={t("Property")}
            value={sort.propertyId}
            onChange={(event) =>
              change(index, { propertyId: event.currentTarget.value })
            }
          >
            <option value={titlePropertyId}>{t("Title")}</option>
            <option value={updatedAtPropertyId}>{t("Last updated")}</option>
            {definitions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("Direction")}
            value={sort.direction}
            onChange={(event) =>
              change(index, {
                direction:
                  event.currentTarget.value === "desc" ? "desc" : "asc",
              })
            }
          >
            <option value="asc">{t("Ascending")}</option>
            <option value="desc">{t("Descending")}</option>
          </Select>
          <RemoveButton
            aria-label={t("Remove sort")}
            onClick={() => onChange(sorts.filter((_, i) => i !== index))}
          >
            <CloseIcon size={16} />
          </RemoveButton>
        </ControlRow>
      ))}
      <AddButton
        onClick={() =>
          onChange([
            ...sorts,
            { propertyId: titlePropertyId, direction: "asc" },
          ])
        }
      >
        <PlusIcon size={18} />
        {t("Add sort")}
      </AddButton>
    </Panel>
  );
}

interface PropertiesProps {
  /** The ids of the properties that the view hides. */
  hidden: string[];
  /** The properties of the database. */
  definitions: PropertyDefinition[];
  /** The collection, to add a property to. */
  collection: Collection;
  /** Whether the user can add properties. */
  canManage: boolean;
  /** Called with the changed ids of hidden properties. */
  onChange: (hidden: string[]) => void;
}

/**
 * Chooses which properties a database view shows, and adds new properties.
 *
 * @param props the hidden properties, the properties and the change handler.
 * @returns the property list.
 */
export function PropertiesEditor({
  hidden,
  definitions,
  collection,
  canManage,
  onChange,
}: PropertiesProps) {
  const { t } = useTranslation();
  const [isAdding, setAdding] = React.useState(false);

  return (
    <Panel>
      {!definitions.length && (
        <Text type="tertiary" size="small">
          {t("This collection has no properties yet.")}
        </Text>
      )}
      {definitions.map((definition) => (
        <CheckRow key={definition.id}>
          <input
            type="checkbox"
            checked={!hidden.includes(definition.id)}
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? hidden.filter((id) => id !== definition.id)
                  : [...hidden, definition.id]
              )
            }
          />
          <PropertyTypeIcon type={definition.type} size={16} />
          <span>{definition.name}</span>
        </CheckRow>
      ))}
      {canManage &&
        (isAdding ? (
          <PropertyNew collection={collection} onAdd={() => setAdding(false)} />
        ) : (
          <AddButton onClick={() => setAdding(true)}>
            <PlusIcon size={18} />
            {t("Add property")}
          </AddButton>
        ))}
    </Panel>
  );
}

interface SettingsProps {
  /** The view to change. */
  view: DatabaseView;
  /** Which documents are the rows of the block. */
  scope: DatabaseScope;
  /** Whether the view can be deleted, the last view cannot. */
  canDelete: boolean;
  /** Called with the fields of the view to change. */
  onChange: (patch: Partial<DatabaseView>) => void;
  /** Called with the new scope of the block. */
  onScopeChange: (scope: DatabaseScope) => void;
  /** Called to delete the view. */
  onDelete: () => void;
}

/**
 * Edits a database view: its name and layout, which documents are the rows
 * of the block, and a button to delete the view.
 *
 * @param props the view and the change handlers.
 * @returns the settings form.
 */
export function ViewSettings({
  view,
  scope,
  canDelete,
  onChange,
  onScopeChange,
  onDelete,
}: SettingsProps) {
  const { t } = useTranslation();
  const typeNames = useViewTypeNames();
  const [name, setName] = React.useState(view.name);

  return (
    <Panel>
      <Label htmlFor={`view-name-${view.id}`}>{t("View name")}</Label>
      <Input
        id={`view-name-${view.id}`}
        type="text"
        value={name}
        maxLength={PropertyValidation.maxNameLength}
        onChange={(event) => setName(event.currentTarget.value)}
        onBlur={() => {
          const next = name.trim();
          if (next && next !== view.name) {
            onChange({ name: next });
            return;
          }
          setName(view.name);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
      <Label htmlFor={`view-type-${view.id}`}>{t("Layout")}</Label>
      <Select
        id={`view-type-${view.id}`}
        value={view.type}
        onChange={(event) => {
          const type = Object.values(DatabaseViewType).find(
            (item) => item === event.currentTarget.value
          );
          if (type) {
            onChange({ type });
          }
        }}
      >
        {Object.values(DatabaseViewType).map((type) => (
          <option key={type} value={type}>
            {typeNames[type]}
          </option>
        ))}
      </Select>
      <Label htmlFor={`view-scope-${view.id}`}>{t("Rows")}</Label>
      <Select
        id={`view-scope-${view.id}`}
        value={scope}
        onChange={(event) =>
          onScopeChange(
            event.currentTarget.value === DatabaseScope.Collection
              ? DatabaseScope.Collection
              : DatabaseScope.Children
          )
        }
      >
        <option value={DatabaseScope.Children}>
          {t("Documents nested in this document")}
        </option>
        <option value={DatabaseScope.Collection}>
          {t("All documents in this collection")}
        </option>
      </Select>
      {canDelete && (
        <Button neutral onClick={onDelete}>
          {t("Delete view")}
        </Button>
      )}
    </Panel>
  );
}

const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const ControlRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;

  > select,
  > input {
    flex: 1 1 0;
  }
`;

const Label = styled.label`
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

const Select = styled.select`
  min-width: 0;
  height: 30px;
  padding: 0 4px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  outline: none;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 14px;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }
`;

const Input = styled.input`
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  outline: none;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 14px;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }
`;

const RemoveButton = styled(NudeButton)`
  flex-shrink: 0;
  color: ${s("textTertiary")};

  &:hover {
    color: ${s("text")};
  }
`;

const AddButton = styled(NudeButton)`
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 2px;
  width: auto;
  height: 28px;
  padding: 0 8px 0 2px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;

  &:hover {
    background: ${s("backgroundSecondary")};
    color: ${s("text")};
  }
`;

const CheckRow = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  color: ${s("textSecondary")};
  font-size: 14px;
  cursor: var(--pointer);

  input {
    accent-color: ${s("accent")};
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
