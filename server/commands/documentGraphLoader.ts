import { Op, Sequelize } from "sequelize";
import type { WhereOptions } from "sequelize";
import type { DocumentGraph, GraphEdge } from "@shared/types";
import {
  GraphEdgeType,
  PropertyType,
  maxGraphDepth,
  maxGraphNodes,
} from "@shared/types";
import { relatedIds } from "@shared/utils/properties";
import { Collection, Document, Relationship } from "@server/models";
import { RelationshipType } from "@server/models/Relationship";
import { authorize } from "@server/policies";
import type { Context } from "@server/types";

interface Props {
  /** Limits the graph to the documents of this collection. */
  collectionId?: string;
  /** Limits the graph to the documents around this document, by id or slug. */
  documentId?: string;
  /** How many steps from the document the graph reaches. */
  depth?: number;
  /** The most documents to return. */
  limit?: number;
}

/**
 * Loads the documents that the user can read and the connections between
 * them: links in the text, nesting and relation properties. A document that
 * the user cannot read is never a node, nor the end of an edge.
 *
 * @param ctx the context with the user.
 * @param props the collection or the document to limit the graph to.
 * @returns the nodes and the edges of the graph.
 * @throws AuthorizationError if the user cannot read the collection or the document.
 */
export async function documentGraphLoader(
  ctx: Context,
  { collectionId, documentId, depth = 1, limit = maxGraphNodes }: Props
): Promise<DocumentGraph> {
  const { user } = ctx.auth;
  const base: WhereOptions<Document> = {
    teamId: user.teamId,
    archivedAt: { [Op.eq]: null },
  };

  const find = (where: WhereOptions<Document>, max: number) =>
    Document.findAllWithCtx(ctx, {
      where: { [Op.and]: [base, where] },
      order: [["updatedAt", "DESC"]],
      limit: max,
      includeViews: false,
    });

  let documents: Document[];
  let truncated = false;

  if (documentId) {
    const center = await Document.findByPkWithCtx(ctx, documentId);
    authorize(user, "read", center);

    const found = new Map<string, Document>([[center.id, center]]);
    let frontier = [center];
    const steps = Math.min(Math.max(depth, 1), maxGraphDepth);

    for (let step = 0; step < steps && frontier.length; step++) {
      const ids = frontier.map((document) => document.id);
      const outbound = await neighborIds(ctx, frontier);
      const next = await find(
        {
          [Op.or]: [
            { id: outbound },
            { parentDocumentId: ids },
            relatesToAny(ids),
          ],
        },
        limit + 1
      );

      frontier = [];
      for (const document of next) {
        if (found.has(document.id)) {
          continue;
        }
        if (found.size >= limit) {
          truncated = true;
          break;
        }
        found.set(document.id, document);
        frontier.push(document);
      }
    }
    documents = [...found.values()];
  } else {
    if (collectionId) {
      const collection = await Collection.findByPkWithCtx(ctx, collectionId);
      authorize(user, "readDocument", collection);
      collectionId = collection.id;
    }

    const all = await find(collectionId ? { collectionId } : {}, limit + 1);
    truncated = all.length > limit;
    documents = all.slice(0, limit);
  }

  const collections = await loadCollections(ctx, documents);
  const ids = new Set(documents.map((document) => document.id));
  const edges = new Map<string, GraphEdge>();
  const add = (source: string, target: string, type: GraphEdgeType) => {
    if (source !== target && ids.has(source) && ids.has(target)) {
      edges.set(`${type}:${source}:${target}`, { source, target, type });
    }
  };

  for (const document of documents) {
    if (document.parentDocumentId) {
      add(document.id, document.parentDocumentId, GraphEdgeType.Parent);
    }
    for (const target of relationTargets(document, collections)) {
      add(document.id, target, GraphEdgeType.Relation);
    }
  }

  const links = ids.size
    ? await Relationship.findAll({
        attributes: ["documentId", "reverseDocumentId"],
        where: {
          type: RelationshipType.Backlink,
          documentId: [...ids],
          reverseDocumentId: [...ids],
        },
      })
    : [];
  for (const link of links) {
    add(link.reverseDocumentId, link.documentId, GraphEdgeType.Link);
  }

  return {
    nodes: documents.map((document) => ({
      id: document.id,
      title: document.title,
      url: document.path,
      icon: document.icon ?? null,
      color:
        document.color ??
        (document.collectionId
          ? (collections.get(document.collectionId)?.color ?? null)
          : null),
      collectionId: document.collectionId ?? null,
      parentDocumentId:
        document.parentDocumentId && ids.has(document.parentDocumentId)
          ? document.parentDocumentId
          : null,
    })),
    edges: [...edges.values()],
    truncated,
  };
}

/**
 * Loads the collections of documents that the user can read, with the
 * properties that they define.
 *
 * @param ctx the context with the user.
 * @param documents the documents.
 * @returns the collections by id.
 */
async function loadCollections(
  ctx: Context,
  documents: Document[]
): Promise<Map<string, Collection>> {
  const collectionIds = [
    ...new Set(
      documents.flatMap((document) =>
        document.collectionId ? [document.collectionId] : []
      )
    ),
  ];
  if (!collectionIds.length) {
    return new Map();
  }

  const collections = await Collection.findAllWithCtx(ctx, {
    where: { id: collectionIds },
  });

  return new Map(collections.map((collection) => [collection.id, collection]));
}

/**
 * The ids of the documents that the relation properties of a document hold.
 *
 * @param document the document.
 * @param collections the collections that define the properties, by id.
 * @returns the ids of the related documents.
 */
function relationTargets(
  document: Document,
  collections: Map<string, Collection>
): string[] {
  const collection = document.collectionId
    ? collections.get(document.collectionId)
    : undefined;
  const properties = document.properties;
  if (!collection || !properties) {
    return [];
  }

  return (collection.propertyDefinitions ?? [])
    .filter((definition) => definition.type === PropertyType.Relation)
    .flatMap((definition) => relatedIds(properties, definition.id));
}

/**
 * The ids of the documents that a set of documents points at: the documents
 * that they link to or are linked from, their parents and the documents in
 * their relation properties. The caller must limit the ids to the documents
 * that the user can read.
 *
 * @param ctx the context with the user.
 * @param documents the documents to start from.
 * @returns the ids of the neighbors.
 */
async function neighborIds(
  ctx: Context,
  documents: Document[]
): Promise<string[]> {
  const ids = documents.map((document) => document.id);
  const [links, collections] = await Promise.all([
    Relationship.findAll({
      attributes: ["documentId", "reverseDocumentId"],
      where: {
        type: RelationshipType.Backlink,
        [Op.or]: [{ documentId: ids }, { reverseDocumentId: ids }],
      },
    }),
    loadCollections(ctx, documents),
  ]);

  return [
    ...new Set([
      ...links.flatMap((link) => [link.documentId, link.reverseDocumentId]),
      ...documents.flatMap((document) =>
        document.parentDocumentId ? [document.parentDocumentId] : []
      ),
      ...documents.flatMap((document) =>
        relationTargets(document, collections)
      ),
    ]),
  ];
}

/**
 * The condition that matches the documents with a property value that is a
 * list holding one of the given document ids, which is how a relation is
 * stored.
 *
 * @param ids the ids of the related documents.
 * @returns the where condition.
 */
function relatesToAny(ids: string[]): WhereOptions<Document> {
  const sequelize = Document.sequelize;
  if (!sequelize || !ids.length) {
    return { id: [] };
  }

  // The ids are escaped into the SQL because a literal cannot use replacements.
  const list = ids.map((id) => sequelize.escape(id)).join(", ");

  return Sequelize.literal(
    `EXISTS (
      SELECT 1 FROM jsonb_each("document"."properties") AS property
      WHERE jsonb_typeof(property.value) = 'array'
        AND jsonb_exists_any(property.value, ARRAY[${list}]::text[])
    )`
  );
}
