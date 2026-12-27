import { randomUUID } from "node:crypto";
import { omit } from "es-toolkit";
import { Op } from "sequelize";
import type { PropertyDefinition, RelationPairing } from "@shared/types";
import { PropertyType } from "@shared/types";
import { PropertyValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import { Collection, Document } from "@server/models";
import { authorize, can } from "@server/policies";
import type { Context } from "@server/types";
import { mirrorRelation, relatedIds } from "./documentRelationsSyncer";

interface Props {
  /** The collection whose properties change, with its current properties. */
  collection: Collection;
  /** The complete new list of properties, as sent by the client. */
  definitions: PropertyDefinition[];
}

/**
 * Makes an id for a property, the way the app does.
 *
 * @returns a short random id.
 */
function propertyId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 10);
}

/**
 * Locks a collection and loads it with its properties.
 *
 * @param ctx the request context.
 * @param id the id of the collection.
 * @returns the collection, or null if the workspace has none with this id.
 */
async function lockCollection(
  ctx: Context,
  id: string
): Promise<Collection | null> {
  const { transaction } = ctx;

  return Collection.unscoped().findOne({
    where: { id, teamId: ctx.auth.user.teamId },
    transaction,
    lock: transaction?.LOCK.NO_KEY_UPDATE,
  });
}

/**
 * Turns the other side of a two-way relation into a one-way relation. Its
 * values stay as they are.
 *
 * @param ctx the request context.
 * @param pairing the property on the other side.
 */
async function unpair(ctx: Context, pairing: RelationPairing): Promise<void> {
  const target = await lockCollection(ctx, pairing.collectionId);
  const definitions = target?.propertyDefinitions ?? [];
  const mirror = definitions.find((item) => item.id === pairing.propertyId);
  if (!target || !mirror?.relation?.pairedWith) {
    return;
  }

  target.propertyDefinitions = definitions.map((item) =>
    item.id === mirror.id
      ? { ...item, relation: omit(mirror.relation ?? {}, ["pairedWith"]) }
      : item
  );
  await target.saveWithCtx(ctx);
}

/**
 * Adds the property that mirrors a relation to the collection that the
 * relation points to, and fills it in for the values that exist already.
 *
 * @param ctx the request context.
 * @param collection the collection that defines the relation.
 * @param definition the relation.
 * @param targetId the id of the collection that the relation points to.
 * @returns the property that was added.
 * @throws {ValidationError} if the relation cannot be shown on both sides.
 */
async function pair(
  ctx: Context,
  collection: Collection,
  definition: PropertyDefinition,
  targetId: string | undefined
): Promise<RelationPairing> {
  if (!targetId) {
    throw ValidationError(
      "Choose the collection that the relation points to first"
    );
  }
  if (targetId === collection.id) {
    throw ValidationError(
      "A relation to the same collection cannot be shown on both sides"
    );
  }

  const { user } = ctx.auth;
  await lockCollection(ctx, targetId);
  const target = await Collection.findByPkWithCtx(ctx, targetId);
  authorize(user, "update", target);

  const definitions = target.propertyDefinitions ?? [];
  if (definitions.length >= PropertyValidation.maxDefinitions) {
    throw ValidationError(
      "The related collection has the most properties it can have"
    );
  }

  const names = new Set(definitions.map((item) => item.name));
  const base = collection.name.slice(0, PropertyValidation.maxNameLength - 4);
  let name = base;
  for (let number = 2; names.has(name); number++) {
    name = `${base} ${number}`;
  }

  const pairing = { collectionId: targetId, propertyId: propertyId() };
  target.propertyDefinitions = [
    ...definitions,
    {
      id: pairing.propertyId,
      name,
      type: PropertyType.Relation,
      relation: {
        collectionId: collection.id,
        pairedWith: { collectionId: collection.id, propertyId: definition.id },
      },
    },
  ];
  await target.saveWithCtx(ctx);

  // The values that the relation has already are mirrored once.
  const sources = await Document.unsafeFindAll({
    scope: null,
    attributes: ["id", "properties"],
    where: {
      collectionId: collection.id,
      teamId: collection.teamId,
      properties: { [Op.ne]: null },
    },
    transaction: ctx.transaction,
  });
  const add = new Map<string, string[]>();
  for (const source of sources) {
    for (const id of relatedIds(source.properties, definition.id)) {
      add.set(id, [...(add.get(id) ?? []), source.id]);
    }
  }
  await mirrorRelation(ctx, {
    teamId: collection.teamId,
    pairing,
    add,
    remove: new Map(),
  });

  return pairing;
}

/**
 * Prepares the new list of properties of a collection for saving. Relations
 * are checked: the collection that one points to must be readable by the
 * user. Two-way relations are kept consistent: the paired property is added
 * to the related collection when a relation is shown on both sides, and it
 * becomes a one-way relation when the pairing ends, also when the relation is
 * deleted or pointed at another collection. The pairing itself is set by the
 * server only.
 *
 * @param ctx the request context.
 * @param props the collection and the new list of properties.
 * @returns the properties to store on the collection.
 * @throws {ValidationError} if a relation is not valid.
 */
export default async function collectionPropertiesUpdater(
  ctx: Context,
  { collection, definitions }: Props
): Promise<PropertyDefinition[]> {
  const { user } = ctx.auth;
  const previous = new Map(
    (collection.propertyDefinitions ?? [])
      .filter((item) => item.type === PropertyType.Relation)
      .map((item) => [item.id, item])
  );
  const result: PropertyDefinition[] = [];

  for (const input of definitions) {
    const rest = omit(input, ["relation"]);
    if (input.type !== PropertyType.Relation) {
      result.push(rest);
      continue;
    }

    const before = previous.get(input.id)?.relation;
    const targetId = input.relation?.collectionId;
    const isSameTarget = before?.collectionId === targetId;
    let pairedWith = isSameTarget ? before?.pairedWith : undefined;

    if (targetId && !isSameTarget) {
      const target = await Collection.findByPkWithCtx(ctx, targetId);
      if (!target || !can(user, "read", target)) {
        throw ValidationError("The related collection could not be found");
      }
    }

    // A relation that points elsewhere no longer mirrors the old collection.
    if (before?.pairedWith && !isSameTarget) {
      await unpair(ctx, before.pairedWith);
    }

    const isTwoWay = input.relation?.twoWay ?? !!pairedWith;
    if (isTwoWay && !pairedWith) {
      pairedWith = await pair(ctx, collection, input, targetId);
    } else if (!isTwoWay && pairedWith) {
      await unpair(ctx, pairedWith);
      pairedWith = undefined;
    }

    result.push(
      targetId || pairedWith
        ? {
            ...rest,
            relation: {
              ...(targetId ? { collectionId: targetId } : {}),
              ...(pairedWith ? { pairedWith } : {}),
            },
          }
        : rest
    );
  }

  // A relation that is deleted, or turned into another type, leaves the
  // other side as a one-way relation.
  const kept = new Set(
    result
      .filter((item) => item.type === PropertyType.Relation)
      .map((item) => item.id)
  );
  for (const [id, before] of previous) {
    if (!kept.has(id) && before.relation?.pairedWith) {
      await unpair(ctx, before.relation.pairedWith);
    }
  }

  return result;
}
