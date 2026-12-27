import { Op } from "sequelize";
import { NotificationEventType } from "@shared/types";
import { Document, Notification, User } from "@server/models";
import { sequelize } from "@server/storage/database";
import { canUserAccessDocument } from "@server/utils/permissions";
import { TaskPriority } from "./base/BaseTask";
import type { Props } from "./base/CronTask";
import { CronTask, TaskInterval } from "./base/CronTask";

/** The most documents that one run of the task handles. */
const batchLimit = 500;

/**
 * Notifies the verifier of a document when its verification has expired, so
 * that they can review the document and verify it again. Each expiry is
 * notified once.
 */
export default class DocumentVerificationExpiredNotificationsTask extends CronTask {
  public async perform({ limit, partition }: Props) {
    const documents = await Document.unsafeFindAll({
      scope: null,
      attributes: ["id"],
      where: {
        verificationExpiresAt: { [Op.lte]: new Date() },
        verificationExpiryNotifiedAt: { [Op.is]: null },
        verifiedById: { [Op.ne]: null },
        ...this.getPartitionWhereClause("id", partition),
      },
      order: [["verificationExpiresAt", "ASC"]],
      limit: Math.min(limit, batchLimit),
    });

    for (const { id } of documents) {
      await this.notify(id);
    }
  }

  public get cron() {
    return {
      interval: TaskInterval.Hour,
    };
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Background,
    };
  }

  /**
   * Marks the expiry of one document as notified and notifies its verifier.
   *
   * @param documentId the id of the document.
   */
  private async notify(documentId: string) {
    const verifierId = await sequelize.transaction(async (transaction) => {
      // The row is locked and read again, so that an expiry is claimed by one
      // worker and a verification renewed in the meantime is left alone.
      const document = await Document.unscoped().findOne({
        attributes: [
          "id",
          "verifiedById",
          "verificationExpiresAt",
          "verificationExpiryNotifiedAt",
          "publishedAt",
          "archivedAt",
        ],
        where: { id: documentId },
        transaction,
        lock: transaction.LOCK.NO_KEY_UPDATE,
      });

      if (
        !document?.verifiedById ||
        !document.verificationExpiresAt ||
        document.verificationExpiresAt > new Date() ||
        document.verificationExpiryNotifiedAt
      ) {
        return undefined;
      }

      await Document.unscoped().update(
        { verificationExpiryNotifiedAt: new Date() },
        {
          where: { id: document.id },
          transaction,
          hooks: false,
          silent: true,
        }
      );

      return document.publishedAt && !document.archivedAt
        ? document.verifiedById
        : undefined;
    });

    if (!verifierId) {
      return;
    }

    const recipient = await User.findByPk(verifierId);
    if (
      !recipient ||
      recipient.isSuspended ||
      !recipient.subscribedToEventType(
        NotificationEventType.VerificationExpired
      ) ||
      !(await canUserAccessDocument(recipient, documentId))
    ) {
      return;
    }

    await Notification.create({
      event: NotificationEventType.VerificationExpired,
      userId: recipient.id,
      teamId: recipient.teamId,
      documentId,
    });
  }
}
