import { v4 as uuidv4 } from "uuid";
import type {
  DatabaseRow,
  DatabaseView,
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
  RollupConfig,
  ViewFilter,
  ViewSort,
} from "../types";
import { FilterOperator, PropertyType, RollupAggregate } from "../types";
import { PropertyValidation } from "../validations";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id of the pseudo property that is the title of a document. */
export const titlePropertyId = "title";

/** The id of the pseudo property that is the last update of a document. */
export const updatedAtPropertyId = "updatedAt";

/** The id of the pseudo property that is the creation of a document. */
export const createdAtPropertyId = "createdAt";

const computedTypes = new Set<PropertyType>([
  PropertyType.Rollup,
  PropertyType.Formula,
  PropertyType.CreatedBy,
  PropertyType.UpdatedBy,
  PropertyType.CreatedAt,
  PropertyType.UpdatedAt,
]);

/**
 * Makes an id for a property or for an option of a property.
 *
 * @returns a short random id.
 */
export function createPropertyId(): string {
  return uuidv4().replace(/-/g, "").slice(0, 10);
}

/**
 * The document ids that a relation property holds.
 *
 * @param values the property values of a document.
 * @param propertyId the id of the relation property.
 * @returns the ids, empty if the property has no value.
 */
export function relatedIds(
  values: PropertyValues | null | undefined,
  propertyId: string
): string[] {
  const value = values?.[propertyId];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Whether the value of a property type is calculated when it is shown, and
 * so never stored on the document.
 *
 * @param type the type of the property.
 * @returns true for rollups, formulas and the created and updated types.
 */
export function isComputedType(type: PropertyType): boolean {
  return computedTypes.has(type);
}

/**
 * Whether users can set the value of a property type.
 *
 * @param type the type of the property.
 * @returns false for calculated types and for unique IDs, which the server
 * assigns.
 */
export function isEditableType(type: PropertyType): boolean {
  return !isComputedType(type) && type !== PropertyType.UniqueId;
}

/** A place on the map. */
export interface LocationValue {
  /** The latitude in degrees, from -90 to 90. */
  lat: number;
  /** The longitude in degrees, from -180 to 180. */
  lng: number;
  /** The name of the place, if it has one. */
  name: string;
}

/**
 * Read the value of a location property: `lat,lng` followed by an optional
 * name, for example `52.37,4.9 Amsterdam`.
 *
 * @param value the stored value.
 * @returns the place, or undefined if the value is not a location.
 */
export function parseLocation(value: unknown): LocationValue | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const match =
    /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?:\s+(.*))?$/.exec(
      value
    );
  if (!match) {
    return undefined;
  }
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return undefined;
  }
  return { lat, lng, name: (match[3] ?? "").trim() };
}

/**
 * Write a place as the value of a location property.
 *
 * @param location the place.
 * @returns the value to store.
 */
export function formatLocation(location: LocationValue): string {
  const round = (degrees: number) => Number(degrees.toFixed(6));
  return `${round(location.lat)},${round(location.lng)} ${location.name}`.trim();
}

// A date and time as an ISO string compares by its day against a date.
const dayOf = (value: string): string =>
  /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;

/** The result of checking a property value. */
export type NormalizedValue =
  | {
      /** The value is valid. */
      ok: true;
      /** The value to store, null to clear the property. */
      value: PropertyValue;
    }
  | {
      /** The value is not valid. */
      ok: false;
      /** Why the value is not valid. */
      message: string;
    };

const invalid = (message: string): NormalizedValue => ({ ok: false, message });
const valid = (value: PropertyValue): NormalizedValue => ({ ok: true, value });

/**
 * Whether a string is a date in the form YYYY-MM-DD.
 *
 * @param value the string to check.
 * @returns true if the string is a calendar date.
 */
export function isDateValue(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Whether a string is a link that a URL property accepts.
 *
 * @param value the string to check.
 * @returns true for an http, https or mailto link.
 */
export function isUrlValue(value: string): boolean {
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol);
  } catch {
    return false;
  }
}

/**
 * Check a value against the definition of its property, and normalize it.
 *
 * @param definition the definition of the property.
 * @param value the value to check, null or an empty value clears the property.
 * @returns the value to store, or the reason it is not valid.
 */
export function normalizePropertyValue(
  definition: PropertyDefinition,
  value: unknown
): NormalizedValue {
  if (isComputedType(definition.type)) {
    return invalid(`${definition.name} is calculated and cannot be set`);
  }
  if (definition.type === PropertyType.UniqueId) {
    return invalid(`${definition.name} is assigned automatically`);
  }
  if (value === null || value === undefined || value === "") {
    return valid(null);
  }

  const optionIds = new Set((definition.options ?? []).map((o) => o.id));

  switch (definition.type) {
    case PropertyType.Text: {
      if (typeof value !== "string") {
        return invalid(`${definition.name} must be text`);
      }
      const text = value.trim();
      if (text.length > PropertyValidation.maxTextLength) {
        return invalid(`${definition.name} is too long`);
      }
      return valid(text || null);
    }

    case PropertyType.Url: {
      if (typeof value !== "string") {
        return invalid(`${definition.name} must be a link`);
      }
      const text = value.trim();
      if (!text) {
        return valid(null);
      }
      if (text.length > PropertyValidation.maxTextLength || !isUrlValue(text)) {
        return invalid(`${definition.name} must be a valid link`);
      }
      return valid(text);
    }

    case PropertyType.Location: {
      const location = parseLocation(value);
      if (
        !location ||
        location.name.length > PropertyValidation.maxNameLength * 2
      ) {
        return invalid(
          `${definition.name} must be a latitude and a longitude, such as 52.37,4.9`
        );
      }
      return valid(formatLocation(location));
    }

    case PropertyType.Number:
      return typeof value === "number" && Number.isFinite(value)
        ? valid(value)
        : invalid(`${definition.name} must be a number`);

    case PropertyType.Checkbox:
      return typeof value === "boolean"
        ? valid(value)
        : invalid(`${definition.name} must be true or false`);

    case PropertyType.Date:
      return typeof value === "string" && isDateValue(value)
        ? valid(value)
        : invalid(`${definition.name} must be a date`);

    case PropertyType.Select:
      return typeof value === "string" && optionIds.has(value)
        ? valid(value)
        : invalid(`${definition.name} must be one of its options`);

    case PropertyType.User:
      return typeof value === "string" && uuid.test(value)
        ? valid(value)
        : invalid(`${definition.name} must be a user`);

    case PropertyType.MultiSelect:
    case PropertyType.Relation: {
      if (
        !Array.isArray(value) ||
        !value.every((item): item is string => typeof item === "string")
      ) {
        return invalid(`${definition.name} must be a list`);
      }
      const items = [...new Set(value)];
      if (items.length > PropertyValidation.maxItems) {
        return invalid(`${definition.name} has too many items`);
      }
      const allowed =
        definition.type === PropertyType.MultiSelect
          ? items.every((item) => optionIds.has(item))
          : items.every((item) => uuid.test(item));
      if (!allowed) {
        return invalid(`${definition.name} has an item that is not allowed`);
      }
      return valid(items.length ? items : null);
    }

    default:
      return invalid(`${definition.name} has an unknown type`);
  }
}

/**
 * Whether a property value counts as empty.
 *
 * @param value the value.
 * @returns true for no value, an empty text and an empty list.
 */
export function isEmptyValue(value: PropertyValue | undefined): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * The comparisons that a view can filter a property with.
 *
 * @param type the type of the property, undefined for the title.
 * @returns the operators, the first one is the default.
 */
export function filterOperators(type?: PropertyType): FilterOperator[] {
  const empty = [FilterOperator.IsEmpty, FilterOperator.IsNotEmpty];

  switch (type) {
    case PropertyType.Number:
    case PropertyType.UniqueId:
      return [
        FilterOperator.Is,
        FilterOperator.IsNot,
        FilterOperator.GreaterThan,
        FilterOperator.LessThan,
        ...empty,
      ];
    case PropertyType.Date:
    case PropertyType.CreatedAt:
    case PropertyType.UpdatedAt:
      return [
        FilterOperator.Is,
        FilterOperator.Before,
        FilterOperator.After,
        ...empty,
      ];
    case PropertyType.Checkbox:
      return [FilterOperator.Checked, FilterOperator.Unchecked];
    case PropertyType.Select:
    case PropertyType.User:
    case PropertyType.CreatedBy:
    case PropertyType.UpdatedBy:
      return [FilterOperator.Is, FilterOperator.IsNot, ...empty];
    case PropertyType.MultiSelect:
    case PropertyType.Relation:
      return [FilterOperator.Contains, FilterOperator.NotContains, ...empty];
    case PropertyType.Rollup:
    case PropertyType.Formula:
      return [
        FilterOperator.Contains,
        FilterOperator.Is,
        FilterOperator.GreaterThan,
        FilterOperator.LessThan,
        ...empty,
      ];
    default:
      return [
        FilterOperator.Contains,
        FilterOperator.NotContains,
        FilterOperator.Is,
        ...empty,
      ];
  }
}

/**
 * Whether a comparison takes a value to compare with.
 *
 * @param operator the comparison.
 * @returns false for the comparisons that only look at the property.
 */
export function operatorTakesValue(operator: FilterOperator): boolean {
  return ![
    FilterOperator.IsEmpty,
    FilterOperator.IsNotEmpty,
    FilterOperator.Checked,
    FilterOperator.Unchecked,
  ].includes(operator);
}

/**
 * Whether a value matches one condition of a view.
 *
 * @param value the value of the property on the row.
 * @param filter the condition.
 * @returns true if the row passes the condition. A condition that still
 * misses its value passes every row.
 */
export function matchesFilter(
  value: PropertyValue | undefined,
  filter: ViewFilter
): boolean {
  const { operator } = filter;
  const target = filter.value ?? "";

  switch (operator) {
    case FilterOperator.IsEmpty:
      return isEmptyValue(value);
    case FilterOperator.IsNotEmpty:
      return !isEmptyValue(value);
    case FilterOperator.Checked:
      return value === true;
    case FilterOperator.Unchecked:
      return value !== true;
    default:
  }

  if (target === "") {
    return true;
  }

  const text = (input: PropertyValue | undefined) =>
    isEmptyValue(input) ? "" : dayOf(String(input)).toLowerCase();

  switch (operator) {
    case FilterOperator.Contains:
      return Array.isArray(value)
        ? value.includes(target)
        : text(value).includes(target.toLowerCase());
    case FilterOperator.NotContains:
      return Array.isArray(value)
        ? !value.includes(target)
        : !text(value).includes(target.toLowerCase());
    case FilterOperator.Is:
      return typeof value === "number"
        ? value === Number(target)
        : text(value) === target.toLowerCase();
    case FilterOperator.IsNot:
      return typeof value === "number"
        ? value !== Number(target)
        : text(value) !== target.toLowerCase();
    case FilterOperator.GreaterThan:
      return typeof value === "number" && value > Number(target);
    case FilterOperator.LessThan:
      return typeof value === "number" && value < Number(target);
    case FilterOperator.Before:
      return typeof value === "string" && value !== "" && dayOf(value) < target;
    case FilterOperator.After:
      return typeof value === "string" && dayOf(value) > target;
    default:
      return true;
  }
}

/**
 * Compare two property values for sorting, in ascending order. Options sort
 * in the order of the definition. Empty values are equal here, `applyView`
 * puts them last in both directions.
 *
 * @param definition the definition of the property, undefined for built-ins.
 * @param a the first value.
 * @param b the second value.
 * @returns a negative number, zero, or a positive number.
 */
export function compareValues(
  definition: PropertyDefinition | undefined,
  a: PropertyValue | undefined,
  b: PropertyValue | undefined
): number {
  const order = new Map(
    (definition?.options ?? []).map((option, index) => [option.id, index])
  );
  const rank = (value: PropertyValue | undefined): string | number => {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "boolean") {
      return first ? 1 : 0;
    }
    if (typeof first === "string" && order.has(first)) {
      return order.get(first) ?? 0;
    }
    return first ?? "";
  };

  const x = rank(a);
  const y = rank(b);
  if (typeof x === "number" && typeof y === "number") {
    return x - y;
  }
  return String(x).localeCompare(String(y), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/**
 * Get the value that a view filters and sorts a row by.
 *
 * @param row the row.
 * @param propertyId the id of the property, `title` or `updatedAt`.
 * @returns the value.
 */
export function rowValue(
  row: DatabaseRow,
  propertyId: string
): PropertyValue | undefined {
  if (propertyId === titlePropertyId) {
    return row.title;
  }
  if (propertyId === updatedAtPropertyId) {
    return row.updatedAt;
  }
  if (propertyId === createdAtPropertyId) {
    return row.createdAt;
  }
  return row.properties[propertyId];
}

/**
 * Filter and sort rows the way a view asks for.
 *
 * @param rows the rows, with rollup values already calculated.
 * @param definitions the property definitions of the database.
 * @param view the filters and sorts to apply.
 * @returns the rows of the view, in order.
 */
export function applyView<T extends DatabaseRow>(
  rows: T[],
  definitions: PropertyDefinition[],
  view: Pick<DatabaseView, "filters" | "sorts">
): T[] {
  const byId = new Map(definitions.map((d) => [d.id, d]));
  const known = (propertyId: string) =>
    propertyId === titlePropertyId ||
    propertyId === updatedAtPropertyId ||
    propertyId === createdAtPropertyId ||
    byId.has(propertyId);

  const filters = view.filters.filter((f: ViewFilter) => known(f.propertyId));
  const sorts = view.sorts.filter((s: ViewSort) => known(s.propertyId));

  const filtered = rows.filter((row) =>
    filters.every((filter) =>
      matchesFilter(rowValue(row, filter.propertyId), filter)
    )
  );
  if (!sorts.length) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    for (const sort of sorts) {
      const x = rowValue(a, sort.propertyId);
      const y = rowValue(b, sort.propertyId);
      const emptyX = isEmptyValue(x);
      const emptyY = isEmptyValue(y);
      if (emptyX !== emptyY) {
        return emptyX ? 1 : -1;
      }
      const result = compareValues(byId.get(sort.propertyId), x, y);
      if (result !== 0) {
        return sort.direction === "desc" ? -result : result;
      }
    }
    return 0;
  });
}

/**
 * Calculate the value of a rollup property from the related documents.
 *
 * @param config the configuration of the rollup.
 * @param related the property values of each related document that was found.
 * @returns a number, a text for the `list` aggregate, or null if there is
 * nothing to show.
 */
export function computeRollup(
  config: RollupConfig,
  related: PropertyValues[]
): number | string | null {
  if (config.aggregate === RollupAggregate.Count) {
    return related.length;
  }

  const values = config.propertyId
    ? related
        .map((properties) => properties[config.propertyId ?? ""])
        .filter((value) => !isEmptyValue(value))
    : [];
  const numbers = values.filter(
    (value): value is number => typeof value === "number"
  );

  switch (config.aggregate) {
    case RollupAggregate.CountValues:
      return values.length;
    case RollupAggregate.Sum:
      return numbers.reduce((total, value) => total + value, 0);
    case RollupAggregate.Average:
      return numbers.length
        ? numbers.reduce((total, value) => total + value, 0) / numbers.length
        : null;
    case RollupAggregate.Min:
      return numbers.length ? Math.min(...numbers) : null;
    case RollupAggregate.Max:
      return numbers.length ? Math.max(...numbers) : null;
    case RollupAggregate.List:
      return values.length ? values.map(String).join(", ") : null;
    default:
      return null;
  }
}
