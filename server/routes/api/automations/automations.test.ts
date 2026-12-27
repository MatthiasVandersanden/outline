import type { PropertyDefinition } from "@shared/types";
import {
  AutomationActionType,
  AutomationDisabledReason,
  AutomationTriggerType,
  CollectionPermission,
  PropertyType,
} from "@shared/types";
import { AutomationValidation } from "@shared/validations";
import type { Collection, Document, User } from "@server/models";
import { Automation } from "@server/models";
import {
  buildAdmin,
  buildAutomation,
  buildCollection,
  buildDocument,
  buildTemplate,
  buildUser,
  buildViewer,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

const definitions: PropertyDefinition[] = [
  {
    id: "status",
    name: "Status",
    type: PropertyType.Select,
    options: [{ id: "done", name: "Done", color: "#00D084" }],
  },
  { id: "score", name: "Score", type: PropertyType.Number },
];

const trigger = { type: "propertyChanged", propertyId: "status", to: "done" };
const actions = [{ type: "setProperty", propertyId: "score", value: 5 }];

describe("automations", () => {
  let admin: User;
  let member: User;
  let collection: Collection;
  let document: Document;

  beforeEach(async () => {
    admin = await buildAdmin();
    member = await buildUser({ teamId: admin.teamId });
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

  function create(user: User, body: Record<string, unknown>) {
    return server.post("/api/automations.create", user, {
      body: { collectionId: collection.id, name: "Rule", ...body },
    });
  }

  describe("#automations.create", () => {
    it("should require authentication", async () => {
      const res = await server.post("/api/automations.create", {
        body: { collectionId: collection.id, name: "Rule", trigger, actions },
      });
      expect(res.status).toEqual(401);
    });

    it("should create an automation that acts as its creator", async () => {
      const res = await create(admin, { trigger, actions });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data.name).toEqual("Rule");
      expect(body.data.enabled).toBe(true);
      expect(body.data.trigger).toEqual(trigger);
      expect(body.data.actions).toEqual(actions);
      expect(body.data.actorId).toEqual(admin.id);
      expect(body.data.createdById).toEqual(admin.id);
      expect(body.data.nextRunAt).toBeNull();
    });

    it("should not let a member without manage access create one", async () => {
      const res = await create(member, { trigger, actions });
      expect(res.status).toEqual(403);
    });

    it("should not create one in a collection of another team", async () => {
      const outsider = await buildAdmin();
      const res = await create(outsider, { trigger, actions });
      expect(res.status).toEqual(403);
    });

    it("should reject a property that the collection does not have", async () => {
      const res = await create(admin, {
        trigger: { type: "propertyChanged", propertyId: "missing" },
        actions,
      });
      expect(res.status).toEqual(400);
    });

    it("should reject a value that does not fit the property", async () => {
      const res = await create(admin, {
        trigger,
        actions: [{ type: "setProperty", propertyId: "score", value: "five" }],
      });
      expect(res.status).toEqual(400);
    });

    it("should reject a trigger of an unknown shape", async () => {
      const res = await create(admin, {
        trigger: { type: "schedule", interval: "hourly", hour: 1 },
        actions,
      });
      expect(res.status).toEqual(400);
    });

    it("should reject a schedule that sets a property", async () => {
      const res = await create(admin, {
        trigger: { type: "schedule", interval: "daily", hour: 9 },
        actions,
      });
      expect(res.status).toEqual(400);
    });

    it("should set the next run of a schedule", async () => {
      const res = await create(admin, {
        trigger: {
          type: "schedule",
          interval: "weekly",
          hour: 9,
          weekday: 1,
          timezone: "Europe/Brussels",
        },
        actions: [
          {
            type: "createDocument",
            title: "Week of {{date}}",
            parentDocumentId: document.id,
          },
        ],
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(new Date(body.data.nextRunAt).getTime()).toBeGreaterThan(
        Date.now()
      );
    });

    it("should reject a template of another team", async () => {
      const template = await buildTemplate();
      const res = await create(admin, {
        trigger: { type: "documentCreated" },
        actions: [
          { type: "createDocument", title: "x", templateId: template.id },
        ],
      });
      expect(res.status).toEqual(400);
    });

    it("should reject a parent document of another collection", async () => {
      const other = await buildDocument({
        teamId: admin.teamId,
        userId: admin.id,
      });
      const res = await create(admin, {
        trigger: { type: "documentCreated" },
        actions: [
          { type: "createDocument", title: "x", parentDocumentId: other.id },
        ],
      });
      expect(res.status).toEqual(400);
    });

    it("should require a title or a template to create a document", async () => {
      const res = await create(admin, {
        trigger: { type: "documentCreated" },
        actions: [{ type: "createDocument", title: "" }],
      });
      expect(res.status).toEqual(400);
    });

    it("should limit the automations of a collection", async () => {
      await Promise.all(
        Array.from({ length: AutomationValidation.maxPerCollection }, () =>
          Automation.create(
            {
              name: "Rule",
              teamId: admin.teamId,
              collectionId: collection.id,
              createdById: admin.id,
              actorId: admin.id,
              trigger: { type: AutomationTriggerType.DocumentCreated },
              actions: [
                { type: AutomationActionType.CreateDocument, title: "x" },
              ],
            },
            { hooks: false }
          )
        )
      );

      const res = await create(admin, { trigger, actions });
      expect(res.status).toEqual(400);
    });
  });

  describe("#automations.list", () => {
    it("should not list for a user who can only read the collection", async () => {
      await buildAutomation({ collectionId: collection.id, actorId: admin.id });
      const viewer = await buildViewer({ teamId: admin.teamId });
      const res = await server.post("/api/automations.list", viewer, {
        body: { collectionId: collection.id },
      });
      expect(res.status).toEqual(403);
    });

    it("should list the automations of a collection that the user can update", async () => {
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.list", admin, {
        body: { collectionId: collection.id },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].id).toEqual(automation.id);
    });

    it("should not list for a user who cannot read the collection", async () => {
      const privateCollection = await buildCollection({
        teamId: admin.teamId,
        userId: admin.id,
        permission: null,
      });
      const res = await server.post("/api/automations.list", member, {
        body: { collectionId: privateCollection.id },
      });
      expect(res.status).toEqual(403);
    });
  });

  describe("#automations.update", () => {
    it("should rename without changing who the automation acts as", async () => {
      const manager = await buildAdmin({ teamId: admin.teamId });
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.update", manager, {
        body: { id: automation.id, name: "Renamed" },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data.name).toEqual("Renamed");
      expect(body.data.actorId).toEqual(admin.id);
    });

    it("should act as the user who changes the actions", async () => {
      const manager = await buildAdmin({ teamId: admin.teamId });
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.update", manager, {
        body: { id: automation.id, trigger, actions },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data.actions).toEqual(actions);
      expect(body.data.actorId).toEqual(manager.id);
      expect(body.data.createdById).toEqual(admin.id);
    });

    it("should check the automation again when it is switched back on", async () => {
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: member.id,
        enabled: false,
        disabledReason: AutomationDisabledReason.Permission,
      });
      const res = await server.post("/api/automations.update", admin, {
        body: { id: automation.id, enabled: true },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data.enabled).toBe(true);
      expect(body.data.disabledReason).toBeNull();
      expect(body.data.actorId).toEqual(admin.id);
    });

    it("should not switch on an automation that is no longer valid", async () => {
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
        enabled: false,
        actions: [
          {
            type: AutomationActionType.SetProperty,
            propertyId: "removed",
            value: 1,
          },
        ],
      });
      const res = await server.post("/api/automations.update", admin, {
        body: { id: automation.id, enabled: true },
      });
      expect(res.status).toEqual(400);
    });

    it("should clear the next run when a schedule is switched off", async () => {
      const created = await create(admin, {
        trigger: { type: "schedule", interval: "daily", hour: 9 },
        actions: [{ type: "createDocument", title: "Daily" }],
      });
      const { data } = await created.json();
      const res = await server.post("/api/automations.update", admin, {
        body: { id: data.id, enabled: false },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.data.nextRunAt).toBeNull();
    });

    it("should not let a member with write access update one", async () => {
      const privateCollection = await buildCollection({
        teamId: admin.teamId,
        userId: admin.id,
        permission: CollectionPermission.ReadWrite,
      });
      const automation = await buildAutomation({
        collectionId: privateCollection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.update", member, {
        body: { id: automation.id, name: "Renamed" },
      });
      expect(res.status).toEqual(403);
    });

    it("should not find an automation of another team", async () => {
      const outsider = await buildAdmin();
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.update", outsider, {
        body: { id: automation.id, name: "Renamed" },
      });
      expect(res.status).toEqual(404);
    });
  });

  describe("#automations.delete", () => {
    it("should delete an automation", async () => {
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.delete", admin, {
        body: { id: automation.id },
      });

      expect(res.status).toEqual(200);
      expect(await Automation.findByPk(automation.id)).toBeNull();
    });

    it("should not let a member without manage access delete one", async () => {
      const automation = await buildAutomation({
        collectionId: collection.id,
        actorId: admin.id,
      });
      const res = await server.post("/api/automations.delete", member, {
        body: { id: automation.id },
      });

      expect(res.status).toEqual(403);
      expect(await Automation.findByPk(automation.id)).toBeTruthy();
    });
  });
});
