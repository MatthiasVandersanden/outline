import { omit } from "es-toolkit";
import type { PropertyDefinition, RelationPairing } from "@shared/types";
import { PropertyType } from "@shared/types";
import { toError } from "@shared/utils/error";
import { createPropertyId } from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import { Collection } from "@server/models";
import { authorize, can } from "@server/policies";
import MirrorRelationTask from "@server/queues/tasks/MirrorRelationTask";
import { afterCommit } from "@server/storage/transaction";
import type { Context } from "@server/types";

interface Props {
  /**
   * The collection whose properties change. It is locked, and its properties
   * are replaced by the ones that are stored at that moment.
   */
  collection: Collection;
  /** The complete new list of properties, as sent by the client. */
  definitions: PropertyDefinition[];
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
 * The collection and the collections that its relations point to are locked
 * first, so that two changes at the same time cannot pair a relation twice.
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
  const stored = await lockCollections(ctx, collection, definitions);

  // Later changes are compared with what is stored now, not with what was
  // read before the lock.
  collection.set({ propertyDefinitions: stored }, { raw: true });

  const previous = new Map(
    (stored ?? [])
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

    const local = { collectionId: collection.id, propertyId: input.id };
    const before = previous.get(input.id)?.relation;
    const targetId = input.relation?.collectionId;
    const isSameTarget = before?.collectionId === targetId;
    let pairedWith = isSameTarget ? before?.pairedWith : undefined;
    let unpairedFrom = isSameTarget ? before?.unpairedFrom : undefined;

    if (targetId && !isSameTarget) {
      const target = await Collection.findByPkWithCtx(ctx, targetId);
      if (!target || !can(user, "read", target)) {
        throw ValidationError("The related collection could not be found");
      }
    }

    // A relation that points elsewhere no longer mirrors the old collection.
    if (before?.pairedWith && !isSameTarget) {
      await unpair(ctx, before.pairedWith, local, false);
    }

    const isTwoWay = input.relation?.twoWay ?? !!pairedWith;
    if (isTwoWay && !pairedWith) {
      pairedWith = await pair(ctx, collection, input, targetId);
      unpairedFrom = undefined;
    } else if (!isTwoWay && pairedWith) {
      await unpair(ctx, pairedWith, local, true);
      pairedWith = undefined;
    }

    result.push(
      targetId || pairedWith || unpairedFrom
        ? {
            ...rest,
            relation: {
              ...(targetId ? { collectionId: targetId } : {}),
              ...(pairedWith ? { pairedWith } : {}),
              ...(unpairedFrom && !pairedWith ? { unpairedFrom } : {}),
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
      await unpair(
        ctx,
        before.relation.pairedWith,
        { collectionId: collection.id, propertyId: id },
        false
      );
    }
  }

  return result;
}

/**
 * Locks the collection that is edited and every collection that its relations
 * point to, in the order of their ids, so that two changes that pair the same
 * collections in opposite directions do not wait for each other.
 *
 * @param ctx the request context.
 * @param collection the collection that is edited.
 * @param definitions the new list of properties.
 * @returns the properties of the edited collection, read under the lock.
 */
async function lockCollections(
  ctx: Context,
  collection: Collection,
  definitions: PropertyDefinition[]
): Promise<PropertyDefinition[] | null> {
  const { transaction } = ctx;
  const ids = new Set([collection.id]);

  for (const item of [
    ...definitions,
    ...(collection.propertyDefinitions ?? []),
  ]) {
    for (const id of [
      item.relation?.collectionId,
      item.relation?.pairedWith?.collectionId,
    ]) {
      if (id) {
        ids.add(id);
      }
    }
  }

  const locked = await Collection.unsafeFindAll({
    scope: null,
    attributes: ["id", "propertyDefinitions"],
    where: { id: [...ids], teamId: collection.teamId },
    order: [["id", "ASC"]],
    transaction,
    lock: transaction ? transaction.LOCK.NO_KEY_UPDATE : undefined,
  });

  return (
    locked.find((item) => item.id === collection.id)?.propertyDefinitions ??
    null
  );
}

/**
 * Whether two pairings name the same property.
 *
 * @param a a pairing, if any.
 * @param b the pairing to compare it with.
 * @returns true if both name the same property of the same collection.
 */
function isSamePairing(
  a: RelationPairing | undefined,
  b: RelationPairing
): boolean {
  return a?.collectionId === b.collectionId && a.propertyId === b.propertyId;
}

/**
 * Turns the other side of a two-way relation into a one-way relation. Its
 * values stay as they are. The other collection is only changed for a user
 * who may update it. For another user it is left alone: it stops mirroring
 * all the same, because this side no longer points at it.
 *
 * @param ctx the request context.
 * @param pairing the property on the other side.
 * @param local the property on this side, whose pairing ends.
 * @param isReusable whether the other side remembers this side, so that the
 * same property is used when the relation is shown on both sides again.
 */
async function unpair(
  ctx: Context,
  pairing: RelationPairing,
  local: RelationPairing,
  isReusable: boolean
): Promise<void> {
  // The collection was locked before, it is loaded here with the memberships
  // that the policy needs.
  const target = await Collection.findByPkWithCtx(ctx, pairing.collectionId);
  if (!target || !can(ctx.auth.user, "update", target)) {
    return;
  }

  const definitions = target.propertyDefinitions ?? [];
  const mirror = definitions.find((item) => item.id === pairing.propertyId);
  if (!mirror || !isSamePairing(mirror.relation?.pairedWith, local)) {
    return;
  }

  target.propertyDefinitions = definitions.map((item) =>
    item.id === mirror.id
      ? {
          ...item,
          relation: {
            ...omit(mirror.relation ?? {}, ["pairedWith", "unpairedFrom"]),
            ...(isReusable ? { unpairedFrom: local } : {}),
          },
        }
      : item
  );
  await target.saveWithCtx(ctx);
}

/**
 * Shows a relation on the collection that it points to: the property that
 * mirrored it before is used again, otherwise one is added. The values that
 * exist already are mirrored by a background task after the change is saved.
 *
 * @param ctx the request context.
 * @param collection the collection that defines the relation.
 * @param definition the relation.
 * @param targetId the id of the collection that the relation points to.
 * @returns the property on the other side.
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

  // The collection was locked before, it is loaded here with the memberships
  // that the policy needs.
  const target = await Collection.findByPkWithCtx(ctx, targetId);
  authorize(ctx.auth.user, "update", target);

  const local = { collectionId: collection.id, propertyId: definition.id };
  const definitions = target.propertyDefinitions ?? [];

  // A property that mirrored this relation before is used again: one whose
  // pairing was switched off, or one that still points here because the user
  // who ended the pairing could not change this collection.
  const former = definitions.find(
    (item) =>
      item.type === PropertyType.Relation &&
      item.relation?.collectionId === collection.id &&
      (isSamePairing(item.relation.pairedWith, local) ||
        (!item.relation.pairedWith &&
          isSamePairing(item.relation.unpairedFrom, local)))
  );
  const pairing = {
    collectionId: targetId,
    propertyId: former?.id ?? createPropertyId(),
  };
  const relation = { collectionId: collection.id, pairedWith: local };

  if (former) {
    target.propertyDefinitions = definitions.map((item) =>
      item.id === former.id ? { ...item, relation } : item
    );
  } else {
    if (definitions.length >= PropertyValidation.maxDefinitions) {
      throw ValidationError(
        "The related collection has the most properties it can have"
      );
    }

    // The user may update both collections, so the name of this one can be
    // shown on the other.
    const names = new Set(definitions.map((item) => item.name));
    const base = collection.name.slice(0, PropertyValidation.maxNameLength - 4);
    let name = base;
    for (let number = 2; names.has(name); number++) {
      name = `${base} ${number}`;
    }

    target.propertyDefinitions = [
      ...definitions,
      { id: pairing.propertyId, name, type: PropertyType.Relation, relation },
    ];
  }
  await target.saveWithCtx(ctx);

  // The values that exist already are mirrored once, from this side and, for
  // a property that is used again, from the other side too. The pairing is
  // only stored when the transaction commits, so the tasks start after it.
  const sides = former ? [local, pairing] : [local];
  await afterCommit(ctx.transaction, async () => {
    for (const side of sides) {
      try {
        await new MirrorRelationTask().schedule(side);
      } catch (err) {
        Logger.error("Failed to schedule relation backfill", toError(err));
      }
    }
  });

  return pairing;
}
