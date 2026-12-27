import type {
  ChartConfig,
  DatabaseRow,
  PropertyDefinition,
  PropertyValue,
} from "../types";
import { ChartAggregate, PropertyType } from "../types";
import { isEditableType, isEmptyValue } from "./properties";

/** The key of the group of rows that have no value for the property. */
export const emptyGroupKey = "";

/** Rows that share a value of the property that a view is grouped by. */
export interface RowGroup<T> {
  /** The value that the rows share, as text. Empty for rows with no value. */
  key: string;
  /** The rows of the group, in the order of the view. */
  rows: T[];
}

/** One bar, point or slice of a chart. */
export interface ChartPoint {
  /** The key of the group that the point stands for. */
  key: string;
  /** The number that the point shows. */
  value: number;
}

const dateTypes = new Set<PropertyType>([
  PropertyType.Date,
  PropertyType.CreatedAt,
  PropertyType.UpdatedAt,
]);

/**
 * The groups that a value belongs to. A value with several items, such as a
 * multi-select, belongs to one group for each item. Dates are grouped by
 * month.
 *
 * @param definition the definition of the property that is grouped by.
 * @param value the value of the property on a row.
 * @returns the keys of the groups, the empty key if there is no value.
 */
export function groupKeys(
  definition: PropertyDefinition,
  value: PropertyValue | undefined
): string[] {
  if (definition.type === PropertyType.Checkbox) {
    return [value === true ? "true" : "false"];
  }
  if (isEmptyValue(value)) {
    return [emptyGroupKey];
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (dateTypes.has(definition.type)) {
    return [String(value).slice(0, 7)];
  }
  return [String(value)];
}

/**
 * Split rows into groups by the value of a property.
 *
 * The groups of a select property follow the order of its options, and all
 * options have a group if `withEmptyGroups` is set. Other groups are in
 * natural order. The group of rows with no value is last.
 *
 * @param rows the rows, in the order of the view.
 * @param definition the definition of the property to group by.
 * @param withEmptyGroups whether to include the groups that have no rows,
 * for the property types where all groups are known.
 * @returns the groups.
 */
export function groupRows<T extends DatabaseRow>(
  rows: T[],
  definition: PropertyDefinition,
  withEmptyGroups = false
): RowGroup<T>[] {
  const groups = new Map<string, T[]>();
  const known =
    definition.type === PropertyType.Checkbox
      ? ["true", "false"]
      : (definition.options ?? []).map((option) => option.id);

  if (withEmptyGroups) {
    for (const key of known) {
      groups.set(key, []);
    }
  }

  for (const row of rows) {
    for (const key of groupKeys(definition, row.properties[definition.id])) {
      const group = groups.get(key);
      if (group) {
        group.push(row);
      } else {
        groups.set(key, [row]);
      }
    }
  }

  const order = new Map(known.map((key, index) => [key, index]));
  const rank = (key: string) =>
    key === emptyGroupKey
      ? Number.MAX_SAFE_INTEGER
      : (order.get(key) ?? known.length);

  return [...groups.entries()]
    .map(([key, items]) => ({ key, rows: items }))
    .sort(
      (a, b) =>
        rank(a.key) - rank(b.key) ||
        a.key.localeCompare(b.key, undefined, {
          numeric: true,
          sensitivity: "base",
        })
    );
}

/**
 * The value that puts a row in a group, for moving a row to another group or
 * adding a row to a group.
 *
 * @param definition the definition of the property that is grouped by.
 * @param key the key of the group.
 * @returns the value to store, null to clear the property, or undefined if
 * rows cannot be put in the groups of this property.
 */
export function valueForGroup(
  definition: PropertyDefinition,
  key: string
): PropertyValue | undefined {
  if (!isEditableType(definition.type)) {
    return undefined;
  }

  switch (definition.type) {
    case PropertyType.Checkbox:
      return key === "true";
    case PropertyType.Select:
    case PropertyType.User:
    case PropertyType.Text:
    case PropertyType.Url:
      return key === emptyGroupKey ? null : key;
    case PropertyType.MultiSelect:
    case PropertyType.Relation:
      return key === emptyGroupKey ? null : [key];
    case PropertyType.Number: {
      if (key === emptyGroupKey) {
        return null;
      }
      const value = Number(key);
      return Number.isFinite(value) ? value : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The value of a row after it is moved from one group to another. A value
 * with several items keeps its other items.
 *
 * @param definition the definition of the property that is grouped by.
 * @param current the value of the row before the move.
 * @param fromKey the key of the group that the row leaves.
 * @param toKey the key of the group that the row enters.
 * @returns the value to store, null to clear the property, or undefined if
 * rows cannot be moved between the groups of this property.
 */
export function valueAfterMove(
  definition: PropertyDefinition,
  current: PropertyValue | undefined,
  fromKey: string,
  toKey: string
): PropertyValue | undefined {
  const isList =
    definition.type === PropertyType.MultiSelect ||
    definition.type === PropertyType.Relation;
  if (!isList || !Array.isArray(current)) {
    return valueForGroup(definition, toKey);
  }

  const items = current.filter((item) => item !== fromKey && item !== toKey);
  if (toKey !== emptyGroupKey) {
    items.push(toKey);
  }
  return items.length ? items : null;
}

/**
 * Whether a view can be grouped by a property.
 *
 * @param definition the definition of the property.
 * @returns false for the types whose values are nearly always different.
 */
export function canGroupBy(definition: PropertyDefinition): boolean {
  return definition.type !== PropertyType.Location;
}

/**
 * Calculate the points of a chart: one number for each group of rows.
 *
 * @param groups the groups of rows.
 * @param config how the rows of a group become a number.
 * @returns the points, in the order of the groups.
 */
export function chartPoints<T extends DatabaseRow>(
  groups: RowGroup<T>[],
  config: Pick<ChartConfig, "aggregate" | "valueProperty">
): ChartPoint[] {
  return groups.map((group) => {
    if (config.aggregate === ChartAggregate.Count || !config.valueProperty) {
      return { key: group.key, value: group.rows.length };
    }

    const numbers = group.rows
      .map((row) => row.properties[config.valueProperty ?? ""])
      .filter((value): value is number => typeof value === "number");
    const total = numbers.reduce((sum, value) => sum + value, 0);

    return {
      key: group.key,
      value:
        config.aggregate === ChartAggregate.Average
          ? numbers.length
            ? total / numbers.length
            : 0
          : total,
    };
  });
}
