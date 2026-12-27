import { subHours } from "date-fns";
import type { ScheduleTrigger } from "@shared/types";
import {
  AutomationActionType,
  AutomationInterval,
  AutomationTriggerType,
} from "@shared/types";
import type { Automation, Collection, User } from "@server/models";
import { Document } from "@server/models";
import {
  buildAdmin,
  buildAutomation,
  buildCollection,
} from "@server/test/factories";
import RunScheduledAutomationsTask from "./RunScheduledAutomationsTask";

const props = {
  limit: 100,
  partition: { partitionIndex: 0, partitionCount: 1 },
};

const daily: ScheduleTrigger = {
  type: AutomationTriggerType.Schedule,
  interval: AutomationInterval.Daily,
  hour: 9,
  timezone: "UTC",
};

describe("RunScheduledAutomationsTask", () => {
  let admin: User;
  let collection: Collection;

  beforeEach(async () => {
    admin = await buildAdmin();
    collection = await buildCollection({
      teamId: admin.teamId,
      userId: admin.id,
    });
  });

  async function buildScheduled(
    overrides: Partial<Automation> = {}
  ): Promise<Automation> {
    const automation = await buildAutomation({
      collectionId: collection.id,
      actorId: admin.id,
      trigger: daily,
      actions: [
        { type: AutomationActionType.CreateDocument, title: "Daily {{date}}" },
      ],
    });

    // The model sets the next run itself, a missed run is written directly.
    await automation.update(overrides, { hooks: false });
    return automation;
  }

  function createdDocuments() {
    return Document.findAll({ where: { collectionId: collection.id } });
  }

  it("should set the next run when a schedule is created", async () => {
    const automation = await buildScheduled();

    expect(automation.nextRunAt).toBeTruthy();
    expect(automation.nextRunAt?.getUTCHours()).toEqual(9);
    expect(automation.nextRunAt?.getTime()).toBeGreaterThan(Date.now());
  });

  it("should run a due automation once and move its schedule on", async () => {
    const automation = await buildScheduled({
      nextRunAt: subHours(new Date(), 72),
    });

    await new RunScheduledAutomationsTask().perform(props);

    const documents = await createdDocuments();
    expect(documents).toHaveLength(1);
    expect(documents[0].title).toMatch(/^Daily \d{4}-\d{2}-\d{2}$/);
    expect(documents[0].publishedAt).toBeTruthy();
    expect(documents[0].createdById).toEqual(admin.id);

    await automation.reload();
    expect(automation.nextRunAt?.getTime()).toBeGreaterThan(Date.now());
    expect(automation.lastRunAt).toBeTruthy();

    // A second pass finds nothing that is due.
    await new RunScheduledAutomationsTask().perform(props);
    expect(await createdDocuments()).toHaveLength(1);
  });

  it("should not run an automation that is not due or switched off", async () => {
    await buildScheduled();
    const disabled = await buildScheduled();
    await disabled.update({ enabled: false });

    await new RunScheduledAutomationsTask().perform(props);

    expect(await createdDocuments()).toHaveLength(0);
    await disabled.reload();
    expect(disabled.nextRunAt).toBeNull();
  });

  it("should let only one worker take a due automation", async () => {
    const automation = await buildScheduled({
      nextRunAt: subHours(new Date(), 1),
    });
    const now = new Date();

    const claims = await Promise.all([
      RunScheduledAutomationsTask.claim(automation.id, now),
      RunScheduledAutomationsTask.claim(automation.id, now),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("should switch off a due automation whose actor is suspended", async () => {
    await buildAdmin({ teamId: admin.teamId });
    const automation = await buildScheduled({
      nextRunAt: subHours(new Date(), 1),
    });
    await admin.update({ suspendedAt: new Date() });

    await new RunScheduledAutomationsTask().perform(props);

    expect(await createdDocuments()).toHaveLength(0);
    await automation.reload();
    expect(automation.enabled).toBe(false);
    expect(automation.nextRunAt).toBeNull();
  });
});
