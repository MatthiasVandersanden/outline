import type { Transaction } from "sequelize";
import isUUID from "validator/lib/isUUID";
import type {
  PropertyDefinition,
  PropertyValues,
  RelationPairing,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import { relatedIds } from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import { Collection, Document } from "@server/models";
import type { Context } from "@server/types";

interface Props {
  /** The document whose property values change. */
  document: Document;
  /** The properties of the collection of the document. */
  definitions: PropertyDefinition[];
  /** The property values of the document before the change. */
  previous: PropertyValues | null;
  /** The property values of the document after the change. */
  next: PropertyValues;
}

interface LockProps {
  /** The id of the team that the documents belong to. */
  teamId: string;
  /** The ids of the documents to lock. */
  ids: string[];
}

interface PairedProps {
  /** The id of the team. */
  teamId: string;
  /** The id of the collection that defines the relation. */
  collectionId: string;
  /** The relation. */
  definition: PropertyDefinition;
}

interface MirrorProps {
  /** The id of the team that the documents belong to. */
  teamId: string;
  /** The paired property, and the collection that defines it. */
  pairing: RelationPairing;
  /** The ids of the documents to add, by the id of the document to add them to. */
  add: Map<string, string[]>;
  /** The ids of the documents to remove, by the id of the document to remove them from. */
  remove: Map<string, string[]>;
  /**
   * What happens when a document cannot take another item: "throw" refuses
   * the change, "skip" leaves the item out and counts it.
   */
  whenFull: "throw" | "skip";
}

interface DetachProps {
  /** The id of the team that the documents belong to. */
  teamId: string;
  /** The id of the collection that the documents leave. */
  collectionId: string;
  /** The properties of that collection. */
  definitions: PropertyDefinition[];
  /** The ids of the documents that leave the collection. */
  documentIds: string[];
  /** Whether the relation values of the documents themselves are removed. */
  clearOwn: boolean;
}

/**
 * Checks the relation values of a document that is about to be saved, and
 * keeps the other side of two-way relations in step. A document that is added
 * to a relation must be readable by the user and in the collection that the
 * relation points to. For a two-way relation the related documents get, or
 * lose, this document in the paired property, in the same transaction.
 *
 * The user does not need the right to edit the related documents, and these
 * may be locked: the change on the other side is a consequence of an edit
 * that the user is allowed to make, it is not an edit of the related document.
 *
 * @param ctx the request context.
 * @param props the document, its properties and its values before and after.
 * @throws {ValidationError} if a related document is not allowed, or if it
 * cannot take another item in the paired property.
 */
export default async function documentRelationsSyncer(
  ctx: Context,
  { document, definitions, previous, next }: Props
): Promise<void> {
  const { collectionId, teamId } = document;
  if (!collectionId) {
    return;
  }

  for (const definition of definitions) {
    if (definition.type !== PropertyType.Relation) {
      continue;
    }

    const before = relatedIds(previous, definition.id);
    const after = relatedIds(next, definition.id);
    const added = [...new Set(after.filter((id) => !before.includes(id)))];
    const removed = before.filter((id) => !after.includes(id));
    if (!added.length && !removed.length) {
      continue;
    }

    // The same message for a document that does not exist, that the user
    // cannot read and that is in another collection, so that none is revealed.
    if (added.length) {
      const target = definition.relation?.collectionId;
      const count = added.every((id) => isUUID(id))
        ? await Document.countWithCtx(ctx, {
            where: { id: added, ...(target ? { collectionId: target } : {}) },
            includeDrafts: true,
          })
        : 0;
      if (count !== added.length) {
        throw ValidationError(
          `${definition.name} has an item that is not allowed`
        );
      }
    }

    const pairing = definition.relation?.pairedWith;
    const isMirrored =
      !!pairing &&
      (await isPaired(ctx.transaction, { teamId, collectionId, definition }));
    if (!pairing || !isMirrored) {
      continue;
    }

    await mirrorRelation(ctx.transaction, {
      teamId,
      pairing,
      add: new Map(added.map((id) => [id, [document.id]])),
      remove: new Map(removed.map((id) => [id, [document.id]])),
      whenFull: "throw",
    });
  }
}

/**
 * The ids of the documents that a change of property values can touch on the
 * other side of a relation: every document id in the new values and in the
 * values that they replace. The properties are not looked up, so the result
 * can hold ids that turn out not to be related documents.
 *
 * @param changes the new values, by property id.
 * @param current the values that the document has now.
 * @returns the ids, without duplicates.
 */
export function relationCandidateIds(
  changes: Record<string, unknown>,
  current: PropertyValues | null | undefined
): string[] {
  const ids = new Set<string>();

  for (const [propertyId, value] of Object.entries(changes)) {
    for (const item of [
      ...(Array.isArray(value) ? value : []),
      ...relatedIds(current, propertyId),
    ]) {
      if (typeof item === "string" && isUUID(item)) {
        ids.add(item);
      }
    }
  }
  return [...ids];
}

/**
 * Locks documents in the order of their ids and reads their property values
 * under the lock. Every writer of relation values locks the documents on both
 * sides in one call, before any other document lock, so that two writers
 * never wait for each other. Documents in the trash are included.
 *
 * @param transaction the transaction to hold the locks in.
 * @param props the team and the ids of the documents.
 * @returns the documents that exist, with their id, collection and values.
 */
export async function lockRelatedDocuments(
  transaction: Transaction | null | undefined,
  { teamId, ids }: LockProps
): Promise<Document[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) {
    return [];
  }

  return Document.unsafeFindAll({
    scope: null,
    attributes: ["id", "collectionId", "properties"],
    where: { id: unique, teamId },
    paranoid: false,
    order: [["id", "ASC"]],
    transaction,
    lock: transaction ? transaction.LOCK.NO_KEY_UPDATE : undefined,
  });
}

/**
 * Whether a paired property still mirrors a relation: it exists, it is a
 * relation, and it points back. A side whose pairing was ended by a user who
 * could not change the other collection fails this check from both sides.
 *
 * @param transaction the transaction to read in.
 * @param props the team, the collection and the relation.
 * @returns true if values must be mirrored.
 */
export async function isPaired(
  transaction: Transaction | null | undefined,
  { teamId, collectionId, definition }: PairedProps
): Promise<boolean> {
  const pairing = definition.relation?.pairedWith;
  if (!pairing || pairing.collectionId === collectionId) {
    return false;
  }

  const target = await Collection.unscoped().findOne({
    attributes: ["id", "propertyDefinitions"],
    where: { id: pairing.collectionId, teamId },
    transaction,
  });
  const mirror = (target?.propertyDefinitions ?? []).find(
    (item) => item.id === pairing.propertyId
  );
  const back = mirror?.relation?.pairedWith;

  return (
    mirror?.type === PropertyType.Relation &&
    back?.collectionId === collectionId &&
    back.propertyId === definition.id
  );
}

/**
 * Writes one side of a two-way relation: adds and removes document ids in the
 * paired property of the related documents. The documents are locked, their
 * values are read under the lock and replaced, and they are not marked as
 * edited. Locked documents are written too, see `documentRelationsSyncer`.
 *
 * @param transaction the transaction to write in.
 * @param props the paired property and the ids to add and to remove.
 * @returns the number of items that were left out because a document was full.
 * @throws {ValidationError} if a document is full and `whenFull` is "throw".
 */
export async function mirrorRelation(
  transaction: Transaction | null | undefined,
  { teamId, pairing, add, remove, whenFull }: MirrorProps
): Promise<number> {
  const targets = await lockRelatedDocuments(transaction, {
    teamId,
    ids: [...add.keys(), ...remove.keys()],
  });
  let skipped = 0;

  for (const target of targets) {
    if (target.collectionId !== pairing.collectionId) {
      continue;
    }

    const removed = new Set(remove.get(target.id) ?? []);
    const current = relatedIds(target.properties, pairing.propertyId);
    const kept = current.filter((id) => !removed.has(id));
    const additions = [...new Set(add.get(target.id) ?? [])].filter(
      (id) => !kept.includes(id) && !removed.has(id)
    );
    const room = Math.max(PropertyValidation.maxItems - kept.length, 0);

    if (additions.length > room) {
      if (whenFull === "throw") {
        throw ValidationError(
          `A related document has the most items that a relation can have (${PropertyValidation.maxItems})`
        );
      }
      skipped += additions.length - room;
    }

    const merged = [...kept, ...additions.slice(0, room)];
    if (
      merged.length === current.length &&
      merged.every((id, index) => id === current[index])
    ) {
      continue;
    }

    // The stored object is replaced, not changed in place.
    const properties: PropertyValues = { ...target.properties };
    if (merged.length) {
      properties[pairing.propertyId] = merged;
    } else {
      delete properties[pairing.propertyId];
    }
    await writeProperties(transaction, target.id, properties);
  }

  return skipped;
}

/**
 * Takes documents out of the relations of the collection that they leave,
 * when they are moved or deleted for good: the related documents of two-way
 * relations lose them in the paired property. The relation values of the
 * documents themselves can be removed too, they mean nothing in another
 * collection.
 *
 * @param transaction the transaction to write in.
 * @param props the collection that is left and the documents that leave it.
 * @returns the new property values of the documents whose own values were
 * removed, by document id.
 */
export async function detachRelations(
  transaction: Transaction | null | undefined,
  { teamId, collectionId, definitions, documentIds, clearOwn }: DetachProps
): Promise<Map<string, PropertyValues | null>> {
  const cleared = new Map<string, PropertyValues | null>();
  const relations = definitions.filter(
    (definition) => definition.type === PropertyType.Relation
  );
  if (!relations.length || !documentIds.length) {
    return cleared;
  }

  const documents = await lockRelatedDocuments(transaction, {
    teamId,
    ids: documentIds,
  });

  for (const definition of relations) {
    const remove = new Map<string, string[]>();
    for (const document of documents) {
      for (const id of relatedIds(document.properties, definition.id)) {
        remove.set(id, [...(remove.get(id) ?? []), document.id]);
      }
    }

    const pairing = definition.relation?.pairedWith;
    if (!remove.size || !pairing) {
      continue;
    }
    if (!(await isPaired(transaction, { teamId, collectionId, definition }))) {
      continue;
    }

    await mirrorRelation(transaction, {
      teamId,
      pairing,
      add: new Map(),
      remove,
      whenFull: "skip",
    });
  }

  if (!clearOwn) {
    return cleared;
  }

  for (const document of documents) {
    const properties: PropertyValues = { ...document.properties };
    const held = relations.filter((definition) => definition.id in properties);
    if (!held.length) {
      continue;
    }
    for (const definition of held) {
      delete properties[definition.id];
    }
    cleared.set(
      document.id,
      await writeProperties(transaction, document.id, properties)
    );
  }

  return cleared;
}

/**
 * Stores the property values of a document without running hooks and without
 * a new update time: the change is not an edit of the document.
 *
 * @param transaction the transaction to write in.
 * @param id the id of the document.
 * @param properties the values to store.
 * @returns the values as stored, null if none are left.
 */
async function writeProperties(
  transaction: Transaction | null | undefined,
  id: string,
  properties: PropertyValues
): Promise<PropertyValues | null> {
  const stored = Object.keys(properties).length ? properties : null;

  await Document.unscoped().update(
    { properties: stored },
    { where: { id }, paranoid: false, hooks: false, silent: true, transaction }
  );
  return stored;
}
