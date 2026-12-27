import {
  BulletedListIcon,
  CalendarIcon,
  ClockIcon,
  CloseIcon,
  GlobeIcon,
  GraphIcon,
  ImageIcon,
  InputIcon,
  LightningIcon,
  PlusIcon,
  SortDescendingIcon,
  TableColumnsDistributeIcon,
  TableIcon,
} from "outline-icons";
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
import {
  ChartAggregate,
  ChartType,
  DatabaseViewType,
  FilterOperator,
  PropertyType,
} from "@shared/types";
import { DatabaseScope } from "@shared/utils/database";
import { canGroupBy } from "@shared/utils/grouping";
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
import Tooltip from "~/components/Tooltip";
import { DocumentPicker } from "../DocumentPicker";
import { defaultChart } from "./ChartLayout";
import { oneColor, timelineGroupPatch } from "./timelineView";

/** A value that a filter can compare with, and how to show it. */
export interface Choice {
  /** The stored value. */
  value: string;
  /** The text shown to the user. */
  label: string;
}

const viewTypeIcons: Record<
  DatabaseViewType,
  React.ComponentType<{ size?: number }>
> = {
  [DatabaseViewType.Table]: TableIcon,
  [DatabaseViewType.List]: BulletedListIcon,
  [DatabaseViewType.Gallery]: ImageIcon,
  [DatabaseViewType.Form]: InputIcon,
  [DatabaseViewType.Board]: TableColumnsDistributeIcon,
  [DatabaseViewType.Calendar]: CalendarIcon,
  [DatabaseViewType.Timeline]: SortDescendingIcon,
  [DatabaseViewType.Chart]: GraphIcon,
  [DatabaseViewType.Feed]: ClockIcon,
  [DatabaseViewType.Map]: GlobeIcon,
};

interface ViewTypeIconProps {
  /** The layout of the view. */
  type: DatabaseViewType;
  /** The size of the icon in pixels. */
  size?: number;
}

/**
 * The icon of a layout of a database view.
 *
 * @param props the layout and the size.
 * @returns the icon.
 */
export function ViewTypeIcon({ type, size = 18 }: ViewTypeIconProps) {
  const Icon = viewTypeIcons[type];
  return <Icon size={size} />;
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
      [DatabaseViewType.Board]: t("Board"),
      [DatabaseViewType.Calendar]: t("Calendar"),
      [DatabaseViewType.Timeline]: t("Timeline"),
      [DatabaseViewType.Chart]: t("Chart"),
      [DatabaseViewType.Feed]: t("Feed"),
      [DatabaseViewType.Map]: t("Map"),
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
                    definition && dateTypes.has(definition.type)
                      ? "date"
                      : "text"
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
            <Tooltip content={t("Remove filter")}>
              <RemoveButton
                aria-label={t("Remove filter")}
                onClick={() => onChange(filters.filter((_, i) => i !== index))}
              >
                <CloseIcon size={16} />
              </RemoveButton>
            </Tooltip>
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
          <Tooltip content={t("Remove sort")}>
            <RemoveButton
              aria-label={t("Remove sort")}
              onClick={() => onChange(sorts.filter((_, i) => i !== index))}
            >
              <CloseIcon size={16} />
            </RemoveButton>
          </Tooltip>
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
  /** The properties of the database. */
  definitions: PropertyDefinition[];
  /** Which documents are the rows of the block. */
  scope: DatabaseScope;
  /** The title of the document that a linked view shows the rows of. */
  sourceTitle?: string;
  /** The id of the document that contains the block. */
  documentId?: string;
  /** Whether the view can be deleted, the last view cannot. */
  canDelete: boolean;
  /** Called with the fields of the view to change. */
  onChange: (patch: Partial<DatabaseView>) => void;
  /** Called with the new scope of the block, and the document of a link. */
  onScopeChange: (scope: DatabaseScope, sourceId?: string) => void;
  /** Called to delete the view. */
  onDelete: () => void;
  /** Called to open the automations, for users that can manage them. */
  onAutomations?: () => void;
}

interface PropertySelectProps {
  /** The id of the control. */
  id: string;
  /** The label of the control. */
  label: string;
  /** The id of the chosen property. */
  value: string | undefined;
  /** The properties to choose from. */
  options: PropertyDefinition[];
  /** The text of the choice for no property. */
  none: string;
  /** Called with the id of the chosen property, undefined for none. */
  onChange: (propertyId: string | undefined) => void;
}

/** A labelled control that chooses one property, or none. */
function PropertySelect({
  id,
  label,
  value,
  options,
  none,
  onChange,
}: PropertySelectProps) {
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        value={options.some((item) => item.id === value) ? value : ""}
        onChange={(event) => onChange(event.currentTarget.value || undefined)}
      >
        <option value="">{none}</option>
        {options.map((definition) => (
          <option key={definition.id} value={definition.id}>
            {definition.name}
          </option>
        ))}
      </Select>
    </>
  );
}

const dateTypes = new Set<PropertyType>([
  PropertyType.Date,
  PropertyType.CreatedAt,
  PropertyType.UpdatedAt,
]);

/**
 * Edits a database view: its name and layout, the options of the layout
 * such as grouping, which documents are the rows of the block, and a button
 * to delete the view.
 *
 * @param props the view and the change handlers.
 * @returns the settings form.
 */
export function ViewSettings({
  view,
  definitions,
  scope,
  sourceTitle,
  documentId,
  canDelete,
  onChange,
  onScopeChange,
  onDelete,
  onAutomations,
}: SettingsProps) {
  const { t } = useTranslation();
  const typeNames = useViewTypeNames();
  const [name, setName] = React.useState(view.name);
  const [isLinking, setLinking] = React.useState(false);
  const { type } = view;
  const groupable = definitions.filter(canGroupBy);
  const numbers = definitions.filter((item) =>
    [PropertyType.Number, PropertyType.Rollup, PropertyType.Formula].includes(
      item.type
    )
  );
  const chart = view.chart ?? defaultChart;
  const isCategorized =
    type === DatabaseViewType.Board || type === DatabaseViewType.Chart;
  const hasGroups = ![
    DatabaseViewType.Form,
    DatabaseViewType.Calendar,
    DatabaseViewType.Map,
  ].includes(type);
  const hasSubGroups =
    hasGroups &&
    type !== DatabaseViewType.Chart &&
    type !== DatabaseViewType.Timeline;
  const hasSubItems =
    (type === DatabaseViewType.Table || type === DatabaseViewType.List) &&
    scope !== DatabaseScope.Collection;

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
        value={type}
        onChange={(event) => {
          const next = Object.values(DatabaseViewType).find(
            (item) => item === event.currentTarget.value
          );
          if (next) {
            onChange({ type: next });
          }
        }}
      >
        {Object.values(DatabaseViewType).map((item) => (
          <option key={item} value={item}>
            {typeNames[item]}
          </option>
        ))}
      </Select>

      {type === DatabaseViewType.Chart && (
        <>
          <Label htmlFor={`view-chart-${view.id}`}>{t("Chart")}</Label>
          <Select
            id={`view-chart-${view.id}`}
            value={chart.type}
            onChange={(event) => {
              const next = Object.values(ChartType).find(
                (item) => item === event.currentTarget.value
              );
              if (next) {
                onChange({ chart: { ...chart, type: next } });
              }
            }}
          >
            <option value={ChartType.Bar}>{t("Bar chart")}</option>
            <option value={ChartType.Line}>{t("Line chart")}</option>
            <option value={ChartType.Donut}>{t("Donut chart")}</option>
          </Select>
          <Label htmlFor={`view-measure-${view.id}`}>{t("Show")}</Label>
          <Select
            id={`view-measure-${view.id}`}
            value={
              chart.aggregate === ChartAggregate.Count || !chart.valueProperty
                ? ChartAggregate.Count
                : `${chart.aggregate}:${chart.valueProperty}`
            }
            onChange={(event) => {
              const [aggregate, valueProperty] =
                event.currentTarget.value.split(":");
              onChange({
                chart: {
                  type: chart.type,
                  aggregate:
                    aggregate === ChartAggregate.Sum
                      ? ChartAggregate.Sum
                      : aggregate === ChartAggregate.Average
                        ? ChartAggregate.Average
                        : ChartAggregate.Count,
                  ...(valueProperty ? { valueProperty } : {}),
                },
              });
            }}
          >
            <option value={ChartAggregate.Count}>
              {t("Number of documents")}
            </option>
            {numbers.map((definition) => (
              <React.Fragment key={definition.id}>
                <option value={`${ChartAggregate.Sum}:${definition.id}`}>
                  {t("Sum of {{ name }}", definition)}
                </option>
                <option value={`${ChartAggregate.Average}:${definition.id}`}>
                  {t("Average of {{ name }}", definition)}
                </option>
              </React.Fragment>
            ))}
          </Select>
        </>
      )}

      {hasGroups && (
        <PropertySelect
          id={`view-group-${view.id}`}
          label={
            type === DatabaseViewType.Board
              ? t("Columns")
              : type === DatabaseViewType.Chart
                ? t("Split by")
                : t("Group by")
          }
          value={view.groupBy}
          options={groupable}
          none={isCategorized ? t("First select property") : t("No grouping")}
          onChange={(groupBy) =>
            onChange(
              type === DatabaseViewType.Timeline
                ? timelineGroupPatch(
                    view,
                    groupBy,
                    groupable.some(
                      (item) =>
                        item.id === groupBy && item.type === PropertyType.Select
                    )
                  )
                : { groupBy }
            )
          }
        />
      )}
      {hasSubGroups && (isCategorized || view.groupBy) && (
        <PropertySelect
          id={`view-subgroup-${view.id}`}
          label={t("Sub-group by")}
          value={view.subGroupBy}
          options={groupable.filter((item) => item.id !== view.groupBy)}
          none={t("No sub-groups")}
          onChange={(subGroupBy) => onChange({ subGroupBy })}
        />
      )}
      {type === DatabaseViewType.Calendar && (
        <PropertySelect
          id={`view-date-${view.id}`}
          label={t("Show by")}
          value={view.dateProperty}
          options={definitions.filter((item) => dateTypes.has(item.type))}
          none={t("First date property")}
          onChange={(dateProperty) => onChange({ dateProperty })}
        />
      )}
      {type === DatabaseViewType.Timeline && (
        <>
          <PropertySelect
            id={`view-start-${view.id}`}
            label={t("Start date")}
            value={view.dateProperty}
            options={definitions.filter((item) => dateTypes.has(item.type))}
            none={t("First date property")}
            onChange={(dateProperty) => onChange({ dateProperty })}
          />
          <PropertySelect
            id={`view-end-${view.id}`}
            label={t("End date")}
            value={view.endDateProperty}
            options={definitions.filter(
              (item) =>
                item.type === PropertyType.Date && item.id !== view.dateProperty
            )}
            none={t("No end date")}
            onChange={(endDateProperty) => onChange({ endDateProperty })}
          />
          <PropertySelect
            id={`view-color-${view.id}`}
            label={t("Color by")}
            value={view.colorBy}
            options={definitions.filter(
              (item) => item.type === PropertyType.Select
            )}
            none={t("One color")}
            onChange={(colorBy) => onChange({ colorBy: colorBy ?? oneColor })}
          />
          <PropertySelect
            id={`view-dependency-${view.id}`}
            label={t("Dependencies")}
            value={view.dependencyProperty}
            options={definitions.filter(
              (item) => item.type === PropertyType.Relation
            )}
            none={t("None")}
            onChange={(dependencyProperty) => onChange({ dependencyProperty })}
          />
        </>
      )}
      {type === DatabaseViewType.Map && (
        <PropertySelect
          id={`view-place-${view.id}`}
          label={t("Show by")}
          value={view.locationProperty}
          options={definitions.filter(
            (item) => item.type === PropertyType.Location
          )}
          none={t("First place property")}
          onChange={(locationProperty) => onChange({ locationProperty })}
        />
      )}
      {hasSubItems && (
        <CheckRow>
          <input
            type="checkbox"
            checked={!!view.showSubItems}
            onChange={(event) =>
              onChange({ showSubItems: event.currentTarget.checked })
            }
          />
          {t("Show sub-items")}
        </CheckRow>
      )}

      <Label htmlFor={`view-scope-${view.id}`}>{t("Rows")}</Label>
      <Select
        id={`view-scope-${view.id}`}
        value={isLinking ? DatabaseScope.Document : scope}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === DatabaseScope.Document) {
            setLinking(true);
            return;
          }
          setLinking(false);
          onScopeChange(
            next === DatabaseScope.Collection
              ? DatabaseScope.Collection
              : DatabaseScope.Children
          );
        }}
      >
        <option value={DatabaseScope.Children}>
          {t("Documents nested in this document")}
        </option>
        <option value={DatabaseScope.Collection}>
          {t("All documents in this collection")}
        </option>
        <option value={DatabaseScope.Document}>
          {t("Documents nested in another document")}
        </option>
      </Select>
      {scope === DatabaseScope.Document && !isLinking && (
        <Text type="secondary" size="small">
          {t("Linked to {{ title }}.", { title: sourceTitle ?? t("Untitled") })}{" "}
          <LinkButton onClick={() => setLinking(true)}>
            {t("Change")}
          </LinkButton>
        </Text>
      )}
      {isLinking && (
        <DocumentPicker
          id={`view-source-${view.id}`}
          label={t("Choose the document whose nested documents are the rows")}
          exclude={documentId}
          onSelect={(sourceId) => {
            setLinking(false);
            onScopeChange(DatabaseScope.Document, sourceId);
          }}
        />
      )}
      {onAutomations && (
        <Button neutral icon={<LightningIcon />} onClick={onAutomations}>
          {t("Automations")}
        </Button>
      )}
      {canDelete && (
        <Button neutral onClick={onDelete}>
          {t("Delete view")}
        </Button>
      )}
    </Panel>
  );
}

const LinkButton = styled(NudeButton)`
  display: inline;
  width: auto;
  height: auto;
  color: ${s("accent")};
  font-size: inherit;
  line-height: inherit;

  &:hover {
    text-decoration: underline;
  }
`;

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
