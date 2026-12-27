import type {
  DatabaseRow,
  DatabaseView,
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

/** What a new row starts with. */
export interface NewRow {
  /** The title of the document. */
  title?: string;
  /** The property values of the document. */
  values?: PropertyValues;
  /** The id of the template to create the document from. */
  templateId?: string;
}

/** What every layout of a database view needs to render the rows. */
export interface LayoutProps {
  /** The rows of the view, filtered and sorted. */
  rows: Row[];
  /** The properties that the view shows, in order. */
  columns: PropertyDefinition[];
  /** All properties of the database, shown or not. */
  definitions: PropertyDefinition[];
  /** The view that is shown. */
  view: DatabaseView;
  /** The collection that defines the properties. */
  collection: Collection;
  /** Whether the user can add, change and delete properties. */
  canManage: boolean;
  /** Whether the user can add rows. */
  canCreate: boolean;
  /** Adds a row. Resolves when the row is saved or the attempt has failed. */
  onCreate: (row?: NewRow) => Promise<void>;
  /**
   * Saves a change of the view, such as the scale of a timeline. Undefined
   * for a reader that cannot edit the document of the view.
   */
  onViewChange?: (patch: Partial<DatabaseView>) => void;
  /** The ids of the rows that were added a moment ago, which fade in. */
  newRowIds: ReadonlySet<string>;
  /** The rows for the documents nested in a document, for sub-items. */
  childRows: (documentId: string) => Row[];
}
