import type {
  PropertyDefinition,
  PropertyValues,
  RelationPairing,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import { PropertyValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import { Collection, Document } from "@server/models";
import type { Context } from "@server/types";

interface MirrorProps {
  /** The id of the team that the documents belong to. */
  teamId: string;
  /** The paired property, and the collection that defines it. */
  pairing: RelationPairing;
  /** The ids of the documents to add, by the id of the document to add them to. */
  add: Map<string, string[]>;
  /** The ids of the documents to remove, by the id of the document to remove them from. */
  remove: Map<string, string[]>;
}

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
  return Array.isArray(value) ? value : [];
}

/**
 * Whether a paired property still mirrors a relation: it exists, it is a
 * relation, and it points back.
 *
 * @param ctx the request context.
 * @param teamId the id of the team.
 * @param collectionId the id of the collection that defines the relation.
 * @param definition the relation.
 * @returns true if values must be mirrored.
 */
async function isPaired(
  ctx: Context,
  teamId: string,
  collectionId: string,
  definition: PropertyDefinition
): Promise<boolean> {
  const pairing = definition.relation?.pairedWith;
  if (!pairing || pairing.collectionId === collectionId) {
    return false;
  }

  const target = await Collection.unscoped().findOne({
    attributes: ["id", "propertyDefinitions"],
    where: { id: pairing.collectionId, teamId },
    transaction: ctx.transaction,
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
 * stored values are replaced, and they are not marked as edited.
 *
 * @param ctx the request context.
 * @param props the paired property and the ids to add and to remove.
 */
export async function mirrorRelation(
  ctx: Context,
  { teamId, pairing, add, remove }: MirrorProps
): Promise<void> {
  const { transaction } = ctx;
  const ids = [...new Set([...add.keys(), ...remove.keys()])];
  if (!ids.length) {
    return;
  }

  // Documents in the trash are included, so that they are right when restored.
  const targets = await Document.unsafeFindAll({
    scope: null,
    attributes: ["id", "properties"],
    where: { id: ids, teamId, collectionId: pairing.collectionId },
    paranoid: false,
    order: [["id", "ASC"]],
    transaction,
    lock: transaction?.LOCK.NO_KEY_UPDATE,
  });

  for (const target of targets) {
    const removed = new Set(remove.get(target.id) ?? []);
    const current = relatedIds(target.properties, pairing.propertyId);
    const merged = [...new Set([...current, ...(add.get(target.id) ?? [])])]
      .filter((id) => !removed.has(id))
      .slice(0, PropertyValidation.maxItems);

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

    await Document.unscoped().update(
      { properties: Object.keys(properties).length ? properties : null },
      {
        where: { id: target.id },
        paranoid: false,
        hooks: false,
        silent: true,
        transaction,
      }
    );
  }
}

/**
 * Checks the relation values of a document that is about to be saved, and
 * keeps the other side of two-way relations in step. A document that is added
 * to a relation must be in the collection that the relation points to. For a
 * two-way relation the related documents get, or lose, this document in the
 * paired property, in the same transaction.
 *
 * @param ctx the request context.
 * @param props the document, its properties and its values before and after.
 * @throws {ValidationError} if a related document is not allowed.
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
    if (definition.type !== PropertyType.Relation || !definition.relation) {
      continue;
    }

    const before = relatedIds(previous, definition.id);
    const after = relatedIds(next, definition.id);
    const added = after.filter((id) => !before.includes(id));
    const removed = before.filter((id) => !after.includes(id));
    if (!added.length && !removed.length) {
      continue;
    }

    // The same message for a document that does not exist, that is in another
    // workspace and that is in another collection, so that none is revealed.
    if (added.length) {
      const target = definition.relation.collectionId;
      const count = await Document.unsafeCount({
        scope: null,
        where: {
          id: added,
          teamId,
          ...(target ? { collectionId: target } : {}),
        },
        transaction: ctx.transaction,
      });
      if (count !== added.length) {
        throw ValidationError(
          `${definition.name} has an item that is not allowed`
        );
      }
    }

    const pairing = definition.relation.pairedWith;
    if (!pairing || !(await isPaired(ctx, teamId, collectionId, definition))) {
      continue;
    }

    await mirrorRelation(ctx, {
      teamId,
      pairing,
      add: new Map(added.map((id) => [id, [document.id]])),
      remove: new Map(removed.map((id) => [id, [document.id]])),
    });
  }
}
