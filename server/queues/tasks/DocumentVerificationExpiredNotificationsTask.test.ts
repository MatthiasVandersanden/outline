import { addDays, subDays } from "date-fns";
import { NotificationEventType } from "@shared/types";
import { Document, Notification } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import DocumentVerificationExpiredNotificationsTask from "./DocumentVerificationExpiredNotificationsTask";

const props = {
  limit: 100,
  partition: { partitionIndex: 0, partitionCount: 1 },
};

const buildVerifiedDocument = async (verificationExpiresAt: Date | null) => {
  const user = await buildUser();
  const document = await buildDocument({
    userId: user.id,
    teamId: user.teamId,
  });
  await Document.unscoped().update(
    {
      verifiedAt: subDays(new Date(), 30),
      verifiedById: user.id,
      verificationExpiresAt,
    },
    { where: { id: document.id }, hooks: false, silent: true }
  );
  return { user, document };
};

const notificationsFor = (documentId: string) =>
  Notification.findAll({
    where: {
      documentId,
      event: NotificationEventType.VerificationExpired,
    },
  });

describe("DocumentVerificationExpiredNotificationsTask", () => {
  it("should notify the verifier once when the verification has expired", async () => {
    const { user, document } = await buildVerifiedDocument(
      subDays(new Date(), 1)
    );

    const task = new DocumentVerificationExpiredNotificationsTask();
    await task.perform(props);

    // running twice to make sure the verifier is only notified once
    await task.perform(props);

    const notifications = await notificationsFor(document.id);
    expect(notifications.length).toEqual(1);
    expect(notifications[0].userId).toEqual(user.id);

    await document.reload();
    expect(document.verificationExpiryNotifiedAt).not.toBeNull();
    expect(document.verifiedAt).not.toBeNull();
  });

  it("should not notify before the verification expires", async () => {
    const { document } = await buildVerifiedDocument(addDays(new Date(), 1));

    await new DocumentVerificationExpiredNotificationsTask().perform(props);

    expect((await notificationsFor(document.id)).length).toEqual(0);
  });

  it("should not notify for a verification that does not expire", async () => {
    const { document } = await buildVerifiedDocument(null);

    await new DocumentVerificationExpiredNotificationsTask().perform(props);

    expect((await notificationsFor(document.id)).length).toEqual(0);
  });

  it("should not notify a verifier that turned the notification off", async () => {
    const { user, document } = await buildVerifiedDocument(
      subDays(new Date(), 1)
    );
    user.setNotificationEventType(
      NotificationEventType.VerificationExpired,
      false
    );
    await user.save();

    await new DocumentVerificationExpiredNotificationsTask().perform(props);

    expect((await notificationsFor(document.id)).length).toEqual(0);
  });

  it("should not notify a suspended verifier", async () => {
    const { user, document } = await buildVerifiedDocument(
      subDays(new Date(), 1)
    );
    await user.update({ suspendedAt: new Date() });

    await new DocumentVerificationExpiredNotificationsTask().perform(props);

    expect((await notificationsFor(document.id)).length).toEqual(0);
  });

  it("should not notify for an archived document", async () => {
    const { document } = await buildVerifiedDocument(subDays(new Date(), 1));
    await Document.unscoped().update(
      { archivedAt: new Date() },
      { where: { id: document.id }, hooks: false, silent: true }
    );

    await new DocumentVerificationExpiredNotificationsTask().perform(props);

    expect((await notificationsFor(document.id)).length).toEqual(0);
  });
});
