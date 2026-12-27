import type { PropertyDefinition, PropertyValues } from "@shared/types";
import {
  AuthenticationType,
  AutomationActionType,
  AutomationDisabledReason,
  AutomationTriggerType,
  PropertyType,
  UserRole,
} from "@shared/types";
import documentUpdater from "@server/commands/documentUpdater";
import type { Collection, User } from "@server/models";
import { Document, Event } from "@server/models";
import {
  buildAdmin,
  buildAutomation,
  buildCollection,
  buildDocument,
  buildTemplate,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import type { DocumentEvent } from "@server/types";
import AutomationsProcessor from "./AutomationsProcessor";

const definitions: PropertyDefinition[] = [
  {
    id: "status",
    name: "Status",
    type: PropertyType.Select,
    options: [
      { id: "open", name: "Open", color: "#FF5C80" },
      { id: "done", name: "Done", color: "#00D084" },
    ],
  },
  { id: "reviewed", name: "Reviewed", type: PropertyType.Checkbox },
  { id: "score", name: "Score", type: PropertyType.Number },
];

/**
 * Change properties as a user does, and return the event that the change
 * recorded.
 */
async function changeProperties(
  user: User,
  document: Document,
  properties: PropertyValues
): Promise<DocumentEvent> {
  await withContext(user, async (ctx) =>
    documentUpdater(ctx, {
      document: await Document.findByPkWithCtx(ctx, document.id, {
        rejectOnEmpty: true,
      }),
      properties,
    })
  );
  return latestUpdateEvent(document);
}

async function latestUpdateEvent(document: Document): Promise<DocumentEvent> {
  const event = await Event.findOne({
    where: { documentId: document.id, name: "documents.update" },
    order: [["createdAt", "DESC"]],
    rejectOnEmpty: true,
  });

  return {
    name: "documents.update",
    documentId: document.id,
    collectionId: document.collectionId ?? "",
    teamId: document.teamId,
    actorId: event.actorId ?? "",
    ip: event.ip,
    authType: event.authType,
    changes: event.changes
      ? {
          attributes: event.changes.attributes,
          previous: event.changes.previous,
        }
      : null,
    createdAt: event.createdAt.toISOString(),
  };
}

describe("AutomationsProcessor", () => {
  let admin: User;
  let collection: Collection;
  let document: Document;

  beforeEach(async () => {
    admin = await buildAdmin();
    collection = await buildCollection({
      teamId: admin.teamId,
      userId: admin.id,
      propertyDefinitions: definitions,
    });
    document = await buildDocument({
      teamId: admin.teamId,
      userId: admin.id,
      collectionId: collection.id,
    });
  });

  it("should set a property when the watched property changes", async () => {
    const automation = await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
        to: "done",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
      ],
    });
    const member = await buildUser({ teamId: admin.teamId });
    const event = await changeProperties(member, document, { status: "done" });

    expect(await AutomationsProcessor.shouldQueue(event)).toBe(true);
    await new AutomationsProcessor().perform(event);

    await document.reload();
    expect(document.properties).toEqual({ status: "done", reviewed: true });
    expect(document.lastModifiedById).toEqual(admin.id);

    await automation.reload();
    expect(automation.lastRunAt).toBeTruthy();
    expect(automation.enabled).toBe(true);
  });

  it("should not run for another value or another property", async () => {
    await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
        to: "done",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
      ],
    });
    const processor = new AutomationsProcessor();

    await processor.perform(
      await changeProperties(admin, document, { status: "open" })
    );
    await processor.perform(
      await changeProperties(admin, document, { score: 3 })
    );

    await document.reload();
    expect(document.properties).toEqual({ status: "open", score: 3 });
  });

  it("should not be triggered by the change of an automation", async () => {
    await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "score",
          value: 1,
        },
      ],
    });
    await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "score",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "status",
          value: "open",
        },
      ],
    });
    const processor = new AutomationsProcessor();

    await processor.perform(
      await changeProperties(admin, document, { status: "done" })
    );

    // The change of the first automation is recorded as made by an automation
    // and does not start the second one.
    const event = await latestUpdateEvent(document);
    expect(event.authType).toEqual(AuthenticationType.AUTOMATION);
    expect(await AutomationsProcessor.shouldQueue(event)).toBe(false);
    await processor.perform(event);

    await document.reload();
    expect(document.properties).toEqual({ status: "done", score: 1 });
  });

  it("should not queue an update that changes no property", async () => {
    await withContext(admin, async (ctx) =>
      documentUpdater(ctx, {
        document: await Document.findByPkWithCtx(ctx, document.id, {
          rejectOnEmpty: true,
        }),
        title: "Another title",
      })
    );

    expect(
      await AutomationsProcessor.shouldQueue(await latestUpdateEvent(document))
    ).toBe(false);
  });

  it("should switch off an automation whose actor lost access", async () => {
    const member = await buildUser({ teamId: admin.teamId });
    const automation = await buildAutomation({
      collectionId: collection.id,
      actorId: member.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
      ],
    });
    await member.update({ role: UserRole.Viewer });

    await new AutomationsProcessor().perform(
      await changeProperties(admin, document, { status: "done" })
    );

    await document.reload();
    expect(document.properties).toEqual({ status: "done" });

    await automation.reload();
    expect(automation.enabled).toBe(false);
    expect(automation.disabledReason).toEqual(
      AutomationDisabledReason.Permission
    );
    expect(automation.lastRunAt).toBeNull();
  });

  it("should switch off an automation whose actor is suspended", async () => {
    const member = await buildUser({ teamId: admin.teamId });
    const automation = await buildAutomation({
      collectionId: collection.id,
      actorId: member.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
      ],
    });
    await member.update({ suspendedAt: new Date() });

    await new AutomationsProcessor().perform(
      await changeProperties(admin, document, { status: "done" })
    );

    await automation.reload();
    expect(automation.enabled).toBe(false);
    expect(automation.disabledReason).toEqual(
      AutomationDisabledReason.Permission
    );
  });

  it("should switch off an automation whose property is gone, and undo its earlier actions", async () => {
    const automation = await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
        {
          type: AutomationActionType.SetProperty,
          propertyId: "removed",
          value: 1,
        },
      ],
    });

    await new AutomationsProcessor().perform(
      await changeProperties(admin, document, { status: "done" })
    );

    await document.reload();
    expect(document.properties).toEqual({ status: "done" });

    await automation.reload();
    expect(automation.enabled).toBe(false);
    expect(automation.disabledReason).toEqual(AutomationDisabledReason.Invalid);
  });

  it("should create a document from a template when a document is published", async () => {
    const template = await buildTemplate({
      teamId: admin.teamId,
      userId: admin.id,
      collectionId: collection.id,
      title: "Checklist",
    });
    await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      actions: [
        {
          type: AutomationActionType.CreateDocument,
          title: "",
          templateId: template.id,
          parentDocumentId: document.id,
          properties: { status: "open" },
        },
      ],
    });

    await new AutomationsProcessor().perform({
      name: "documents.publish",
      documentId: document.id,
      collectionId: collection.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
    });

    const created = await Document.findOne({
      where: { parentDocumentId: document.id },
      rejectOnEmpty: true,
    });
    expect(created.title).toEqual("Checklist");
    expect(created.templateId).toEqual(template.id);
    expect(created.collectionId).toEqual(collection.id);
    expect(created.publishedAt).toBeTruthy();
    expect(created.properties).toEqual({ status: "open" });
    expect(created.createdById).toEqual(admin.id);

    // The document that the automation published does not start it again.
    const publish = await Event.findOne({
      where: { documentId: created.id, name: "documents.publish" },
      rejectOnEmpty: true,
    });
    expect(publish.authType).toEqual(AuthenticationType.AUTOMATION);
  });

  it("should ignore automations that are switched off", async () => {
    await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      enabled: false,
      trigger: {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: "status",
      },
      actions: [
        {
          type: AutomationActionType.SetProperty,
          propertyId: "reviewed",
          value: true,
        },
      ],
    });

    await new AutomationsProcessor().perform(
      await changeProperties(admin, document, { status: "done" })
    );

    await document.reload();
    expect(document.properties).toEqual({ status: "done" });
  });
});
