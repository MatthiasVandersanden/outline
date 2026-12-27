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
  /** A value calculated from the other properties of the document. */
  Formula = "formula",
  /** A number that the server assigns once, in order of creation. */
  UniqueId = "uniqueId",
  /** A place, as coordinates with an optional name. */
  Location = "location",
  /** The user that created the document. */
  CreatedBy = "createdBy",
  /** The user that last updated the document. */
  UpdatedBy = "updatedBy",
  /** When the document was created. */
  CreatedAt = "createdAt",
  /** When the document was last updated. */
  UpdatedAt = "updatedAt",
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

/** The property on the other side of a two-way relation. */
export interface RelationPairing {
  /** The id of the collection that defines the paired property. */
  collectionId: string;
  /** The id of the paired property. */
  propertyId: string;
}

/** The configuration of a relation property. */
export interface RelationConfig {
  /**
   * The id of the collection whose documents can be related. Without it the
   * relation accepts any document.
   */
  collectionId?: string;
  /**
   * The property of the related collection that mirrors this relation. The
   * server sets it, a value sent by a client is ignored.
   */
  pairedWith?: RelationPairing;
  /**
   * The property that this relation mirrored until the pairing was switched
   * off. The server sets it, so that the same property is used again when the
   * pairing is switched back on.
   */
  unpairedFrom?: RelationPairing;
  /**
   * Sent with a change of the property to show the relation on the related
   * documents too, or to stop doing so. It is not stored.
   */
  twoWay?: boolean;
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
  /** The configuration of a relation property. */
  relation?: RelationConfig;
  /** The expression of a formula property. */
  formula?: string;
  /** The text shown before the number of a unique ID property. */
  prefix?: string;
}

/**
 * The value of a property on a document. Text, URL, date (YYYY-MM-DD), select
 * (option id), user (user id) and location (`lat,lng` followed by an optional
 * name) are strings. Multi-select (option ids) and relation (document ids)
 * are arrays of strings. A unique ID is a number.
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
  Board = "board",
  Calendar = "calendar",
  Timeline = "timeline",
  Chart = "chart",
  Feed = "feed",
  Map = "map",
}

/** How much time a timeline view shows at once. */
export enum TimelineScale {
  Week = "week",
  Month = "month",
  Quarter = "quarter",
}

/** The shapes that a chart view can draw. */
export enum ChartType {
  Bar = "bar",
  Line = "line",
  Donut = "donut",
}

/** How a chart view turns the rows of a group into one number. */
export enum ChartAggregate {
  Count = "count",
  Sum = "sum",
  Average = "average",
}

/** The configuration of a chart view. */
export interface ChartConfig {
  /** The shape of the chart. */
  type: ChartType;
  /** How the rows of each group become a number. */
  aggregate: ChartAggregate;
  /** The id of the number property to sum or average, if any. */
  valueProperty?: string;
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
  /**
   * The id of the property that the rows are grouped by. It gives the columns
   * of a board and the categories of a chart.
   */
  groupBy?: string;
  /** The id of the property that splits each group again. */
  subGroupBy?: string;
  /**
   * The id of the date property that places rows on a calendar, or that
   * starts their bars on a timeline.
   */
  dateProperty?: string;
  /** The id of the date property that ends the bars on a timeline. */
  endDateProperty?: string;
  /**
   * The id of the select property that colors the bars on a timeline. Without
   * one, the property that the view is grouped by gives the colors.
   */
  colorBy?: string;
  /**
   * The id of the relation property that holds the rows that a row waits
   * for. A timeline draws an arrow for each of them.
   */
  dependencyProperty?: string;
  /** How much time a timeline shows at once. */
  scale?: TimelineScale;
  /** The id of the location property that places rows on a map. */
  locationProperty?: string;
  /** The configuration of a chart view. */
  chart?: ChartConfig;
  /** Whether rows show the documents nested in them. */
  showSubItems?: boolean;
  /** The id of the template that new rows are created from. */
  templateId?: string;
}

/** A document as a row of a database view. */
export interface DatabaseRow {
  /** The id of the document. */
  id: string;
  /** The title of the document. */
  title: string;
  /** When the document was last updated, as an ISO date. */
  updatedAt: string;
  /** When the document was created, as an ISO date. */
  createdAt: string;
  /** The property values of the document. */
  properties: PropertyValues;
}
