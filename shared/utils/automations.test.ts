import type { ScheduleTrigger } from "../types";
import {
  AutomationActionType,
  AutomationInterval,
  AutomationTriggerType,
} from "../types";
import { AutomationValidation } from "../validations";
import {
  changedPropertyIds,
  isActionAllowed,
  matchesPropertyChange,
  nextScheduledRun,
  renderAutomationTitle,
  sanitizeAutomationActions,
  sanitizeAutomationTrigger,
} from "./automations";

const uuid = "4c1a7f7e-6f2b-4c57-9d0e-0a8b5d3c2e11";

function schedule(overrides: Partial<ScheduleTrigger>): ScheduleTrigger {
  return {
    type: AutomationTriggerType.Schedule,
    interval: AutomationInterval.Daily,
    hour: 9,
    timezone: "UTC",
    ...overrides,
  };
}

describe("sanitizeAutomationTrigger", () => {
  it("keeps a property trigger and drops unknown keys", () => {
    expect(
      sanitizeAutomationTrigger({
        type: "propertyChanged",
        propertyId: "status",
        to: "done",
        extra: "x",
      })
    ).toEqual({ type: "propertyChanged", propertyId: "status", to: "done" });
  });

  it("keeps a property trigger without a target value", () => {
    expect(
      sanitizeAutomationTrigger({ type: "propertyChanged", propertyId: "p1" })
    ).toEqual({ type: "propertyChanged", propertyId: "p1" });
  });

  it("rejects a property trigger with a bad id or value", () => {
    expect(
      sanitizeAutomationTrigger({ type: "propertyChanged", propertyId: "a b" })
    ).toBeUndefined();
    expect(
      sanitizeAutomationTrigger({
        type: "propertyChanged",
        propertyId: "p1",
        to: { nested: true },
      })
    ).toBeUndefined();
  });

  it("keeps a document trigger", () => {
    expect(sanitizeAutomationTrigger({ type: "documentCreated" })).toEqual({
      type: "documentCreated",
    });
  });

  it("keeps only the day fields that fit the interval", () => {
    expect(
      sanitizeAutomationTrigger({
        type: "schedule",
        interval: "weekly",
        hour: 8,
        weekday: 1,
        dayOfMonth: 12,
        timezone: "Europe/Brussels",
      })
    ).toEqual({
      type: "schedule",
      interval: "weekly",
      hour: 8,
      weekday: 1,
      timezone: "Europe/Brussels",
    });
  });

  it("defaults the time zone to UTC", () => {
    expect(
      sanitizeAutomationTrigger({
        type: "schedule",
        interval: "daily",
        hour: 0,
      })
    ).toEqual({
      type: "schedule",
      interval: "daily",
      hour: 0,
      timezone: "UTC",
    });
  });

  it.each([
    { type: "schedule", interval: "daily", hour: 24 },
    { type: "schedule", interval: "daily", hour: 1.5 },
    { type: "schedule", interval: "weekly", hour: 1 },
    { type: "schedule", interval: "weekly", hour: 1, weekday: 7 },
    { type: "schedule", interval: "monthly", hour: 1, dayOfMonth: 0 },
    { type: "schedule", interval: "yearly", hour: 1 },
    { type: "schedule", interval: "daily", hour: 1, timezone: "Mars/Olympus" },
    { type: "unknown" },
    null,
    "schedule",
    [],
  ])("rejects %j", (value) => {
    expect(sanitizeAutomationTrigger(value)).toBeUndefined();
  });
});

describe("sanitizeAutomationActions", () => {
  it("keeps valid actions and drops unknown keys", () => {
    expect(
      sanitizeAutomationActions([
        { type: "setProperty", propertyId: "p1", value: null, extra: 1 },
        {
          type: "createDocument",
          title: " Weekly {{date}} ",
          templateId: uuid,
          parentDocumentId: null,
          properties: { p1: ["a", "b"] },
          publish: false,
        },
      ])
    ).toEqual([
      { type: "setProperty", propertyId: "p1", value: null },
      {
        type: "createDocument",
        title: "Weekly {{date}}",
        templateId: uuid,
        properties: { p1: ["a", "b"] },
      },
    ]);
  });

  it("rejects the whole list when one action is not valid", () => {
    expect(
      sanitizeAutomationActions([
        { type: "setProperty", propertyId: "p1", value: 1 },
        { type: "createDocument", title: "x", templateId: "not-a-uuid" },
      ])
    ).toBeUndefined();
  });

  it("rejects an empty list, too many actions and other values", () => {
    expect(sanitizeAutomationActions([])).toBeUndefined();
    expect(sanitizeAutomationActions("x")).toBeUndefined();
    expect(
      sanitizeAutomationActions(
        Array.from({ length: AutomationValidation.maxActions + 1 }, () => ({
          type: "setProperty",
          propertyId: "p1",
          value: 1,
        }))
      )
    ).toBeUndefined();
  });

  it("rejects a title that is too long and a value of a wrong shape", () => {
    expect(
      sanitizeAutomationActions([
        {
          type: "createDocument",
          title: "x".repeat(AutomationValidation.maxTitleLength + 1),
        },
      ])
    ).toBeUndefined();
    expect(
      sanitizeAutomationActions([
        { type: "setProperty", propertyId: "p1", value: [1, 2] },
      ])
    ).toBeUndefined();
    expect(
      sanitizeAutomationActions([{ type: "setProperty", propertyId: "p1" }])
    ).toBeUndefined();
  });
});

describe("isActionAllowed", () => {
  it("does not let a schedule set a property", () => {
    const setProperty = {
      type: AutomationActionType.SetProperty as const,
      propertyId: "p1",
      value: 1,
    };
    const create = {
      type: AutomationActionType.CreateDocument as const,
      title: "x",
    };

    expect(isActionAllowed(schedule({}), setProperty)).toBe(false);
    expect(isActionAllowed(schedule({}), create)).toBe(true);
    expect(
      isActionAllowed(
        { type: AutomationTriggerType.DocumentCreated },
        setProperty
      )
    ).toBe(true);
  });
});

describe("nextScheduledRun", () => {
  it("finds the next hour of a daily schedule", () => {
    expect(
      nextScheduledRun(schedule({}), new Date("2026-03-10T08:59:00Z"))
    ).toEqual(new Date("2026-03-10T09:00:00Z"));
    expect(
      nextScheduledRun(schedule({}), new Date("2026-03-10T09:00:00Z"))
    ).toEqual(new Date("2026-03-11T09:00:00Z"));
  });

  it("uses the time zone of the schedule, through a change of the clock", () => {
    const trigger = schedule({ timezone: "Europe/Brussels" });

    // Winter time is UTC+1, summer time starts on 29 March 2026 and is UTC+2.
    expect(nextScheduledRun(trigger, new Date("2026-03-27T12:00:00Z"))).toEqual(
      new Date("2026-03-28T08:00:00Z")
    );
    expect(nextScheduledRun(trigger, new Date("2026-03-28T12:00:00Z"))).toEqual(
      new Date("2026-03-29T07:00:00Z")
    );
  });

  it("runs once in the hour that the clock repeats", () => {
    const trigger = schedule({ hour: 2, timezone: "Europe/Brussels" });

    // On 25 October 2026 the hour from 02:00 to 03:00 happens twice.
    const first = nextScheduledRun(trigger, new Date("2026-10-24T12:00:00Z"));
    expect(first).toEqual(new Date("2026-10-25T00:00:00Z"));
    expect(nextScheduledRun(trigger, first)).toEqual(
      new Date("2026-10-26T01:00:00Z")
    );
  });

  it("supports time zones with an offset of half an hour", () => {
    expect(
      nextScheduledRun(
        schedule({ timezone: "Asia/Kolkata" }),
        new Date("2026-03-10T00:00:00Z")
      )
    ).toEqual(new Date("2026-03-10T03:30:00Z"));
  });

  it("finds the next day of a weekly schedule", () => {
    // 10 March 2026 is a Tuesday.
    expect(
      nextScheduledRun(
        schedule({ interval: AutomationInterval.Weekly, weekday: 1 }),
        new Date("2026-03-10T10:00:00Z")
      )
    ).toEqual(new Date("2026-03-16T09:00:00Z"));
  });

  it("finds the next day of a monthly schedule", () => {
    expect(
      nextScheduledRun(
        schedule({ interval: AutomationInterval.Monthly, dayOfMonth: 15 }),
        new Date("2026-03-15T09:00:00Z")
      )
    ).toEqual(new Date("2026-04-15T09:00:00Z"));
  });

  it("runs on the last day of a month that is too short", () => {
    const trigger = schedule({
      interval: AutomationInterval.Monthly,
      dayOfMonth: 31,
    });

    expect(nextScheduledRun(trigger, new Date("2026-02-01T00:00:00Z"))).toEqual(
      new Date("2026-02-28T09:00:00Z")
    );
    expect(nextScheduledRun(trigger, new Date("2026-02-28T09:00:00Z"))).toEqual(
      new Date("2026-03-31T09:00:00Z")
    );
  });
});

describe("renderAutomationTitle", () => {
  it("replaces every date placeholder with the date in the time zone", () => {
    const date = new Date("2026-03-10T23:30:00Z");

    expect(renderAutomationTitle("Notes {{date}}", date)).toBe(
      "Notes 2026-03-10"
    );
    expect(
      renderAutomationTitle("{{date}} to {{date}}", date, "Europe/Brussels")
    ).toBe("2026-03-11 to 2026-03-11");
  });

  it("leaves a title without a placeholder as it is", () => {
    expect(renderAutomationTitle("Notes", new Date())).toBe("Notes");
  });
});

describe("changedPropertyIds", () => {
  it("lists properties that were set, changed or cleared", () => {
    expect(
      changedPropertyIds(
        { a: 1, b: "x", c: ["1"], d: true },
        { a: 2, b: "x", c: ["1"], e: "new" }
      ).sort()
    ).toEqual(["a", "d", "e"]);
  });

  it("treats no values as empty values", () => {
    expect(changedPropertyIds(null, { a: 1 })).toEqual(["a"]);
    expect(changedPropertyIds({ a: 1 }, undefined)).toEqual(["a"]);
    expect(changedPropertyIds(null, undefined)).toEqual([]);
  });
});

describe("matchesPropertyChange", () => {
  const trigger = {
    type: AutomationTriggerType.PropertyChanged as const,
    propertyId: "status",
  };

  it("matches any change of the watched property", () => {
    expect(matchesPropertyChange(trigger, ["status"], { status: "a" })).toBe(
      true
    );
    expect(matchesPropertyChange(trigger, ["other"], { other: "a" })).toBe(
      false
    );
  });

  it("matches only the awaited value when one is given", () => {
    const toDone = { ...trigger, to: "done" };

    expect(matchesPropertyChange(toDone, ["status"], { status: "done" })).toBe(
      true
    );
    expect(matchesPropertyChange(toDone, ["status"], { status: "open" })).toBe(
      false
    );
  });

  it("matches a cleared property against null and lists in any order", () => {
    expect(
      matchesPropertyChange({ ...trigger, to: null }, ["status"], {})
    ).toBe(true);
    expect(
      matchesPropertyChange({ ...trigger, to: ["a", "b"] }, ["status"], {
        status: ["b", "a"],
      })
    ).toBe(true);
  });

  it("does not match other kinds of trigger", () => {
    expect(
      matchesPropertyChange(
        { type: AutomationTriggerType.DocumentCreated },
        ["status"],
        { status: "a" }
      )
    ).toBe(false);
  });
});
