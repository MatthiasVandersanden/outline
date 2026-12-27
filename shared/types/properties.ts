/** The kinds of value that a document property can hold. */
export enum PropertyType {
  Text = "text",
  Number = "number",
  Select = "select",
  MultiSelect = "multiSelect",
  Date = "date",
  Checkbox = "checkbox",
  Url = "url",
  User = "user",
  Relation = "relation",
  Rollup = "rollup",
}

/** How a rollup property combines the values of the related documents. */
export enum RollupAggregate {
  Count = "count",
  CountValues = "countValues",
  Sum = "sum",
  Average = "average",
  Min = "min",
  Max = "max",
  List = "list",
}

/** One choice of a select or multi-select property. */
export interface PropertyOption {
  /** The id that documents store as the value. */
  id: string;
  /** The name shown to users. */
  name: string;
  /** The color of the option as hex. */
  color: string;
}

/** The configuration of a rollup property. */
export interface RollupConfig {
  /** The id of the relation property whose documents are combined. */
  relationId: string;
  /** The id of the property to read from each related document, if any. */
  propertyId: string | null;
  /** How the values are combined. */
  aggregate: RollupAggregate;
}

/** A property that the documents of a collection can have. */
export interface PropertyDefinition {
  /** The id that documents store the value under. */
  id: string;
  /** The name shown to users. */
  name: string;
  /** The kind of value. */
  type: PropertyType;
  /** The choices of a select or multi-select property. */
  options?: PropertyOption[];
  /** The configuration of a rollup property. */
  rollup?: RollupConfig;
}

/**
 * The value of a property on a document. Text, URL, date (YYYY-MM-DD), select
 * (option id) and user (user id) are strings. Multi-select (option ids) and
 * relation (document ids) are arrays of strings.
 */
export type PropertyValue = string | number | boolean | string[] | null;

/** The property values of a document, by property id. */
export type PropertyValues = Record<string, PropertyValue>;

/** The layouts that a database view can have. */
export enum DatabaseViewType {
  Table = "table",
  List = "list",
  Gallery = "gallery",
  Form = "form",
}

/** The comparisons that a database view can filter with. */
export enum FilterOperator {
  Contains = "contains",
  NotContains = "notContains",
  Is = "is",
  IsNot = "isNot",
  IsEmpty = "isEmpty",
  IsNotEmpty = "isNotEmpty",
  GreaterThan = "gt",
  LessThan = "lt",
  Before = "before",
  After = "after",
  Checked = "checked",
  Unchecked = "unchecked",
}

/** One condition of a database view. Rows must match every condition. */
export interface ViewFilter {
  /** The id of the property, or `title`. */
  propertyId: string;
  /** The comparison. */
  operator: FilterOperator;
  /** The value to compare with, if the comparison takes one. */
  value?: string;
}

/** One sort level of a database view. */
export interface ViewSort {
  /** The id of the property, `title` or `updatedAt`. */
  propertyId: string;
  /** The direction. */
  direction: "asc" | "desc";
}

/** A saved view of a database block. */
export interface DatabaseView {
  /** The id of the view within the block. */
  id: string;
  /** The name shown on the tab of the view. */
  name: string;
  /** The layout. */
  type: DatabaseViewType;
  /** The conditions that rows must match. */
  filters: ViewFilter[];
  /** The sort levels, most important first. */
  sorts: ViewSort[];
  /** The ids of the properties that the view does not show. */
  hidden: string[];
}

/** A document as a row of a database view. */
export interface DatabaseRow {
  /** The id of the document. */
  id: string;
  /** The title of the document. */
  title: string;
  /** When the document was last updated, as an ISO date. */
  updatedAt: string;
  /** The property values of the document. */
  properties: PropertyValues;
}
