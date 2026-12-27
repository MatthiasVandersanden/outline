import { Op } from "sequelize";
import type { RelationPairing } from "@shared/types";
import { relatedIds } from "@shared/utils/properties";
import {
  isPaired,
  lockRelatedDocuments,
  mirrorRelation,
} from "@server/commands/documentRelationsSyncer";
import Logger from "@server/logging/Logger";
import { Collection, Document } from "@server/models";
import { sequelize } from "@server/storage/database";
import { BaseTask } from "./base/BaseTask";

/** The documents read at once. */
const batchSize = 100;

interface BatchResult {
  /** The number of items that did not fit on the other side. */
  skipped: number;
  /** Whether the relation is still shown on both sides. */
  isPaired: boolean;
}

/**
 * Copies the values that a relation has already to the property that mirrors
 * it, in batches. It runs after a relation is shown on both sides. Documents
 * in the trash are included, so that they are right when they are restored.
 * An item that does not fit, because the related document is full, is left
 * out and counted.
 */
export default class MirrorRelationTask extends BaseTask<RelationPairing> {
  public async perform({ collectionId, propertyId }: RelationPairing) {
    let total = 0;
    let skipped = 0;
    let lastId: string | undefined;

    for (;;) {
      const sources: Document[] = await Document.unsafeFindAll({
        scope: null,
        attributes: ["id", "properties"],
        where: {
          collectionId,
          properties: { [Op.ne]: null },
          ...(lastId ? { id: { [Op.gt]: lastId } } : {}),
        },
        paranoid: false,
        order: [["id", "ASC"]],
        limit: batchSize,
      });
      if (!sources.length) {
        break;
      }
      lastId = sources[sources.length - 1].id;

      const batch = sources.filter(
        (source) => relatedIds(source.properties, propertyId).length
      );
      if (!batch.length) {
        continue;
      }

      const result = await this.mirror(collectionId, propertyId, batch);
      if (!result.isPaired) {
        break;
      }
      total += batch.length;
      skipped += result.skipped;
    }

    Logger.info(
      "task",
      `Mirrored the relation of ${total} documents, ${skipped} items did not fit`,
      { collectionId, propertyId }
    );
  }

  /**
   * Mirrors the values of a batch of documents, on fresh copies that are
   * locked together with the related documents, so that an edit at the same
   * time is not lost.
   *
   * @param collectionId the id of the collection that defines the relation.
   * @param propertyId the id of the relation.
   * @param batch the documents, as read without a lock.
   * @returns what was left out, and whether the pairing still exists.
   */
  private async mirror(
    collectionId: string,
    propertyId: string,
    batch: Document[]
  ): Promise<BatchResult> {
    return sequelize.transaction(async (transaction) => {
      const collection = await Collection.unscoped().findOne({
        attributes: ["id", "teamId", "propertyDefinitions"],
        where: { id: collectionId },
        transaction,
      });
      const definition = (collection?.propertyDefinitions ?? []).find(
        (item) => item.id === propertyId
      );
      const pairing = definition?.relation?.pairedWith;
      if (!collection || !definition || !pairing) {
        return { skipped: 0, isPaired: false };
      }

      const { teamId } = collection;
      if (
        !(await isPaired(transaction, { teamId, collectionId, definition }))
      ) {
        return { skipped: 0, isPaired: false };
      }

      // Both sides are locked in one step, in the order of their ids.
      const ids = new Set(batch.map((source) => source.id));
      const locked = await lockRelatedDocuments(transaction, {
        teamId,
        ids: [
          ...ids,
          ...batch.flatMap((source) =>
            relatedIds(source.properties, propertyId)
          ),
        ],
      });

      const add = new Map<string, string[]>();
      for (const source of locked) {
        if (!ids.has(source.id) || source.collectionId !== collectionId) {
          continue;
        }
        for (const id of relatedIds(source.properties, propertyId)) {
          add.set(id, [...(add.get(id) ?? []), source.id]);
        }
      }

      const skipped = await mirrorRelation(transaction, {
        teamId,
        pairing,
        add,
        remove: new Map(),
        whenFull: "skip",
      });
      return { skipped, isPaired: true };
    });
  }
}
