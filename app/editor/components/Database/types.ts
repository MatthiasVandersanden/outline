import type {
  DatabaseRow,
  PropertyDefinition,
  PropertyValues,
} from "@shared/types";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";

/** A document as a row of a database view, with the document itself. */
export interface Row extends DatabaseRow {
  /** The document of the row. */
  document: Document;
}

/** What every layout of a database view needs to render the rows. */
export interface LayoutProps {
  /** The rows of the view, filtered and sorted. */
  rows: Row[];
  /** The properties that the view shows, in order. */
  columns: PropertyDefinition[];
  /** The collection that defines the properties. */
  collection: Collection;
  /** Whether the user can add, change and delete properties. */
  canManage: boolean;
  /** Whether the user can add rows. */
  canCreate: boolean;
  /** Adds a row, optionally with a title and property values. */
  onCreate: (title?: string, values?: PropertyValues) => Promise<void>;
}
