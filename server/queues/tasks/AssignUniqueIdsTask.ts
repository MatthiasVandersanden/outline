import { Op } from "sequelize";
import { PropertyType } from "@shared/types";
import Logger from "@server/logging/Logger";
import { Collection, Document } from "@server/models";
import { BaseTask } from "./base/BaseTask";

interface Props {
  /** The id of the collection that got a unique ID property. */
  collectionId: string;
  /**
   * The ids of the properties that are new, whose existing values are
   * replaced. Other unique ID properties only get the numbers that miss.
   */
  propertyIds?: string[];
}

/** The documents loaded at once. */
const batchSize = 100;

/**
 * Gives the published documents of a collection a number for each unique ID
 * property that they have no number for yet, oldest document first. It runs
 * after such a property is added to a collection that already has documents.
 */
export default class AssignUniqueIdsTask extends BaseTask<Props> {
  public async perform({ collectionId, propertyIds }: Props) {
    const collection = await Collection.findByPk(collectionId, {
      attributes: ["id", "propertyDefinitions"],
    });
    const hasUniqueId = (collection?.propertyDefinitions ?? []).some(
      (definition) => definition.type === PropertyType.UniqueId
    );
    if (!hasUniqueId) {
      return;
    }

    let total = 0;
    let last: Document | undefined;

    for (;;) {
      const documents: Document[] = await Document.unsafeFindAll({
        attributes: ["id", "createdAt"],
        where: {
          collectionId,
          template: false,
          publishedAt: { [Op.ne]: null },
          ...(last
            ? {
                [Op.or]: [
                  { createdAt: { [Op.gt]: last.createdAt } },
                  { createdAt: last.createdAt, id: { [Op.gt]: last.id } },
                ],
              }
            : {}),
        },
        order: [
          ["createdAt", "ASC"],
          ["id", "ASC"],
        ],
        limit: batchSize,
      });
      if (!documents.length) {
        break;
      }
      last = documents[documents.length - 1];

      for (const { id } of documents) {
        if (await this.assign(id, collectionId, propertyIds)) {
          total++;
        }
      }
    }

    Logger.info("task", `Assigned unique IDs to ${total} documents`, {
      collectionId,
    });
  }

  /**
   * Number one document, on a fresh copy that is locked, so that an edit of
   * its properties at the same time is not lost.
   *
   * @param id the id of the document.
   * @param collectionId the collection that the document must still be in.
   * @param propertyIds the properties to replace the numbers of.
   * @returns whether a number was assigned.
   */
  private async assign(
    id: string,
    collectionId: string,
    propertyIds: string[] | undefined
  ): Promise<boolean> {
    if (!Document.sequelize) {
      return false;
    }

    return Document.sequelize.transaction(async (transaction) => {
      const document = await Document.unsafeFindByPk(id, {
        transaction,
        lock: { level: transaction.LOCK.NO_KEY_UPDATE, of: Document },
      });
      if (!document || document.collectionId !== collectionId) {
        return false;
      }
      const assigned = await document.assignUniqueIds({
        transaction,
        replace: propertyIds ?? false,
      });
      if (assigned) {
        // The number is not an edit, so the document keeps its update
        // time and no revision or notification is created.
        await document.save({ transaction, silent: true, hooks: false });
      }
      return assigned;
    });
  }
}
