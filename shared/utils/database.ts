import type { DatabaseView, ViewFilter, ViewSort } from "../types";
import { DatabaseViewType, FilterOperator } from "../types";
import { PropertyValidation } from "../validations";

/** Which documents are the rows of a database block. */
export enum DatabaseScope {
  /** The documents nested in the document that contains the block. */
  Children = "children",
  /** All documents of the collection. */
  Collection = "collection",
}

/** The attributes of a database block. */
export interface DatabaseAttrs {
  /** Which documents are the rows. */
  scope: DatabaseScope;
  /** The saved views, at least one. */
  views: DatabaseView[];
}

const idPattern = /^[A-Za-z0-9_-]{1,36}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

/**
 * Create a view with no filters or sorts.
 *
 * @param id the id of the view.
 * @param name the name of the view.
 * @param type the layout of the view.
 * @returns the view.
 */
export function createView(
  id: string,
  name: string,
  type = DatabaseViewType.Table
): DatabaseView {
  return { id, name, type, filters: [], sorts: [], hidden: [] };
}

function sanitizeFilter(value: unknown): ViewFilter | undefined {
  if (!isRecord(value) || !idPattern.test(text(value.propertyId, 36))) {
    return undefined;
  }
  const operator = Object.values(FilterOperator).find(
    (item) => item === value.operator
  );
  if (!operator) {
    return undefined;
  }
  return {
    propertyId: text(value.propertyId, 36),
    operator,
    ...(typeof value.value === "string"
      ? { value: text(value.value, PropertyValidation.maxNameLength * 4) }
      : {}),
  };
}

function sanitizeSort(value: unknown): ViewSort | undefined {
  if (!isRecord(value) || !idPattern.test(text(value.propertyId, 36))) {
    return undefined;
  }
  return {
    propertyId: text(value.propertyId, 36),
    direction: value.direction === "desc" ? "desc" : "asc",
  };
}

function sanitizeView(value: unknown, index: number): DatabaseView | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = text(value.id, 36);
  const type =
    Object.values(DatabaseViewType).find((item) => item === value.type) ??
    DatabaseViewType.Table;

  return {
    id: idPattern.test(id) ? id : `view${index}`,
    name: text(value.name, PropertyValidation.maxNameLength).trim() || "View",
    type,
    filters: (Array.isArray(value.filters) ? value.filters : [])
      .slice(0, PropertyValidation.maxDefinitions)
      .map(sanitizeFilter)
      .filter((item): item is ViewFilter => !!item),
    sorts: (Array.isArray(value.sorts) ? value.sorts : [])
      .slice(0, PropertyValidation.maxDefinitions)
      .map(sanitizeSort)
      .filter((item): item is ViewSort => !!item),
    hidden: (Array.isArray(value.hidden) ? value.hidden : [])
      .slice(0, PropertyValidation.maxDefinitions)
      .filter(
        (item): item is string =>
          typeof item === "string" && idPattern.test(item)
      ),
  };
}

/**
 * Check the attributes of a database block. The attributes come from the
 * document, which any editor of the document can change, so every part that
 * is not valid is dropped or replaced by its default.
 *
 * @param value the attributes as they are stored.
 * @returns valid attributes, with at least one view.
 */
export function sanitizeDatabaseAttrs(value: unknown): DatabaseAttrs {
  const input = isRecord(value) ? value : {};
  const seen = new Set<string>();
  const views = (Array.isArray(input.views) ? input.views : [])
    .slice(0, PropertyValidation.maxViews)
    .map(sanitizeView)
    .filter((view): view is DatabaseView => {
      if (!view || seen.has(view.id)) {
        return false;
      }
      seen.add(view.id);
      return true;
    });

  return {
    scope:
      input.scope === DatabaseScope.Collection
        ? DatabaseScope.Collection
        : DatabaseScope.Children,
    views: views.length ? views : [createView("default", "Table")],
  };
}

/**
 * Read the attributes of a database block from their JSON form.
 *
 * @param json the JSON text.
 * @returns valid attributes, the defaults if the text is not valid JSON.
 */
export function parseDatabaseAttrs(
  json: string | null | undefined
): DatabaseAttrs {
  try {
    return sanitizeDatabaseAttrs(JSON.parse(json ?? ""));
  } catch {
    return sanitizeDatabaseAttrs(undefined);
  }
}
