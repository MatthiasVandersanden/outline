/** What an edge of the document graph stands for. */
export enum GraphEdgeType {
  /** The source document has a link to the target document in its text. */
  Link = "link",
  /** The source document is nested under the target document. */
  Parent = "parent",
  /** A relation property of the source document holds the target document. */
  Relation = "relation",
}

/** A document in the document graph. */
export interface GraphNode {
  /** The id of the document. */
  id: string;
  /** The title of the document. */
  title: string;
  /** The path of the document in the app. */
  url: string;
  /** The icon of the document, if it has one. */
  icon: string | null;
  /** The color of the document or of its collection, if any. */
  color: string | null;
  /** The id of the collection of the document, if it is in one. */
  collectionId: string | null;
  /** The id of the document that this one is nested under, if any. */
  parentDocumentId: string | null;
}

/** A connection between two documents in the document graph. */
export interface GraphEdge {
  /** The id of the document that the connection starts at. */
  source: string;
  /** The id of the document that the connection ends at. */
  target: string;
  /** What the connection stands for. */
  type: GraphEdgeType;
}

/** The documents that a user can read, and the connections between them. */
export interface DocumentGraph {
  /** The documents. */
  nodes: GraphNode[];
  /** The connections, each between two of the documents. */
  edges: GraphEdge[];
  /** Whether documents were left out because there are too many. */
  truncated: boolean;
}

/** The most documents that a graph holds. */
export const maxGraphNodes = 1000;

/** The most steps from a document that its local graph reaches. */
export const maxGraphDepth = 3;
