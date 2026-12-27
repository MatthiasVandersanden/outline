import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { PropertyDefinition } from "@shared/types";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import type { DatabaseAttrs } from "@shared/utils/database";
import { DatabaseScope } from "@shared/utils/database";
import { propertyValuesOf } from "~/components/Properties/computed";
import useStores from "~/hooks/useStores";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import type DocumentsStore from "~/stores/DocumentsStore";
import type { NewRow, Row } from "./types";

/** The documents loaded for one block, in pages of `pageSize`. */
const maxPages = 5;
const pageSize = 100;

const emptyDefinitions: PropertyDefinition[] = [];
const emptyRows: Row[] = [];

/** The rows of a database block and what is needed to work with them. */
export interface DatabaseRows {
  /** The collection that defines the properties, if the block has one. */
  collection: Collection | undefined;
  /** The property definitions of the collection. */
  definitions: PropertyDefinition[];
  /** The documents of the block as rows, not yet filtered or sorted. */
  rows: Row[];
  /** Whether the document that a linked view shows could not be loaded. */
  isSourceMissing: boolean;
  /** Whether the rows were loaded, or loading them has failed. */
  isLoaded: boolean;
  /** The rows for the documents nested in a document. */
  childRows: (documentId: string) => Row[];
  /** Adds a row to the block. */
  createRow: (row?: NewRow) => Promise<void>;
}

/** Names one set of rows to load, to tell whether it is the loaded one. */
const loadKey = (
  collectionId: string | undefined,
  parentId: string | undefined,
  scope: DatabaseScope
) => `${scope}:${collectionId ?? ""}:${parentId ?? ""}`;

function toRow(
  document: Document,
  definitions: PropertyDefinition[],
  documents: DocumentsStore
): Row {
  return {
    id: document.id,
    title: document.displayTitle,
    updatedAt: document.updatedAt,
    createdAt: document.createdAt,
    properties: propertyValuesOf(document, definitions, documents),
    document,
  };
}

/**
 * Load the documents of a database block and turn them into rows. Call it
 * from an observer, so that the rows follow the documents in the store.
 *
 * @param attrs the attributes of the block.
 * @param documentId the id of the document that contains the block.
 * @returns the rows, the properties and the functions that work on them.
 */
export function useDatabaseRows(
  attrs: Pick<DatabaseAttrs, "scope" | "sourceId">,
  documentId: string | undefined
): DatabaseRows {
  const { t } = useTranslation();
  const { documents, collections } = useStores();
  const { scope } = attrs;
  const [missingSourceId, setMissingSourceId] = React.useState<string>();
  const [loadedKey, setLoadedKey] = React.useState<string>();

  // The document whose nested documents are the rows, if the scope has one.
  const parentId =
    scope === DatabaseScope.Document
      ? attrs.sourceId
      : scope === DatabaseScope.Children
        ? documentId
        : undefined;
  const anchor = documents.get(
    (scope === DatabaseScope.Document ? attrs.sourceId : documentId) ?? ""
  );
  const collectionId = anchor?.collectionId ?? undefined;
  const collection = collectionId ? collections.get(collectionId) : undefined;
  const definitions = collection?.propertyDefinitions ?? emptyDefinitions;
  const sourceId =
    scope === DatabaseScope.Document ? attrs.sourceId : undefined;

  // A linked view shows the documents of a document that may not be loaded.
  React.useEffect(() => {
    if (!sourceId || documents.get(sourceId)) {
      return;
    }
    documents.fetch(sourceId).catch(() => setMissingSourceId(sourceId));
  }, [documents, sourceId]);

  React.useEffect(() => {
    if (collectionId && !collections.get(collectionId)) {
      void collections.fetch(collectionId).catch(() => undefined);
    }
  }, [collections, collectionId]);

  // Load the documents that are the rows, a page at a time.
  React.useEffect(() => {
    if (!collectionId || (scope !== DatabaseScope.Collection && !parentId)) {
      return;
    }
    let cancelled = false;
    const key = loadKey(collectionId, parentId, scope);

    const load = async () => {
      for (let page = 0; page < maxPages && !cancelled; page++) {
        const results = await documents.fetchPage({
          collectionId,
          ...(parentId ? { parentDocumentId: parentId } : {}),
          limit: pageSize,
          offset: page * pageSize,
        });
        if (results.length < pageSize) {
          return;
        }
      }
    };
    load()
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setLoadedKey(key);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [documents, collectionId, parentId, scope]);

  // One pass over the documents of the collection serves the rows and the
  // sub-items of every row.
  const published = collectionId
    ? documents.publishedInCollection(collectionId)
    : undefined;
  const byParent = new Map<string, Document[]>();
  for (const item of published ?? []) {
    const key = item.parentDocumentId ?? "";
    const siblings = byParent.get(key);
    if (siblings) {
      siblings.push(item);
    } else {
      byParent.set(key, [item]);
    }
  }

  const candidates =
    scope === DatabaseScope.Collection
      ? (published ?? [])
      : parentId
        ? (byParent.get(parentId) ?? [])
        : [];
  const rows = collection
    ? candidates
        .filter((item) => item.id !== documentId)
        .map((item) => toRow(item, definitions, documents))
    : emptyRows;

  const childRows = (id: string) =>
    (byParent.get(id) ?? []).map((item) => toRow(item, definitions, documents));

  const createRow = async ({ title = "", values, templateId }: NewRow = {}) => {
    if (!collectionId) {
      return;
    }
    try {
      const created = await documents.create(
        {
          collectionId,
          parentDocumentId: parentId,
          title,
          ...(templateId
            ? { templateId }
            : { data: ProsemirrorDataHelper.getEmpty() }),
        },
        { publish: true }
      );
      collection?.addDocument(created, parentId);

      const filled = Object.fromEntries(
        Object.entries(values ?? {}).filter(([, value]) => value !== null)
      );
      if (Object.keys(filled).length) {
        await created.setProperties(filled);
      }
    } catch {
      toast.error(t("The document could not be created."));
    }
  };

  return {
    collection,
    definitions,
    rows,
    isSourceMissing: !!sourceId && missingSourceId === sourceId,
    isLoaded: loadedKey === loadKey(collectionId, parentId, scope),
    childRows,
    createRow,
  };
}
