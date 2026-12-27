import { isEqual } from "es-toolkit";
import type {
  AutomationAction,
  AutomationTrigger,
  PropertyValue,
  PropertyValues,
  ScheduleTrigger,
} from "../types";
import {
  AutomationActionType,
  AutomationInterval,
  AutomationTriggerType,
} from "../types";
import { AutomationValidation, PropertyValidation } from "../validations";

/** The text in the title of a created document that the date replaces. */
export const automationDatePlaceholder = "{{date}}";

const idPattern = /^[A-Za-z0-9_-]{1,36}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hourMs = 60 * 60 * 1000;

// A month has at most 31 days, so the next run is always within this window.
const maxHoursAhead = 32 * 24;

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

/**
 * Whether a string names a time zone that this runtime knows.
 *
 * @param timezone the IANA name of the time zone.
 * @returns true if dates can be formatted in the time zone.
 */
export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Check the shape of a property value. Whether the value fits its property is
 * checked against the definition of the property where the value is used.
 *
 * @param value the value as it was received or stored.
 * @returns the value, undefined if it is not a property value.
 */
export function sanitizePropertyValue(
  value: unknown
): PropertyValue | undefined {
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "string") {
    return value.length <= PropertyValidation.maxTextLength ? value : undefined;
  }
  if (
    Array.isArray(value) &&
    value.length <= PropertyValidation.maxItems &&
    value.every(
      (item): item is string =>
        typeof item === "string" &&
        item.length <= PropertyValidation.maxTextLength
    )
  ) {
    return value;
  }
  return undefined;
}

function sanitizeSchedule(
  value: Record<string, unknown>
): ScheduleTrigger | undefined {
  const interval = Object.values(AutomationInterval).find(
    (item) => item === value.interval
  );
  const timezone = typeof value.timezone === "string" ? value.timezone : "UTC";

  if (
    !interval ||
    !isInteger(value.hour, 0, 23) ||
    timezone.length > 64 ||
    !isValidTimezone(timezone)
  ) {
    return undefined;
  }

  const base = {
    type: AutomationTriggerType.Schedule as const,
    interval,
    hour: value.hour,
    timezone,
  };

  if (interval === AutomationInterval.Weekly) {
    return isInteger(value.weekday, 0, 6)
      ? { ...base, weekday: value.weekday }
      : undefined;
  }
  if (interval === AutomationInterval.Monthly) {
    return isInteger(value.dayOfMonth, 1, 31)
      ? { ...base, dayOfMonth: value.dayOfMonth }
      : undefined;
  }
  return base;
}

/**
 * Check the trigger of an automation, dropping every key that is not part of
 * it.
 *
 * @param value the trigger as it was received or stored.
 * @returns the trigger, undefined if it is not valid.
 */
export function sanitizeAutomationTrigger(
  value: unknown
): AutomationTrigger | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  switch (value.type) {
    case AutomationTriggerType.DocumentCreated:
      return { type: AutomationTriggerType.DocumentCreated };

    case AutomationTriggerType.PropertyChanged: {
      if (
        typeof value.propertyId !== "string" ||
        !idPattern.test(value.propertyId)
      ) {
        return undefined;
      }
      if (value.to === undefined) {
        return {
          type: AutomationTriggerType.PropertyChanged,
          propertyId: value.propertyId,
        };
      }
      const to = sanitizePropertyValue(value.to);
      return to === undefined
        ? undefined
        : {
            type: AutomationTriggerType.PropertyChanged,
            propertyId: value.propertyId,
            to,
          };
    }

    case AutomationTriggerType.Schedule:
      return sanitizeSchedule(value);

    default:
      return undefined;
  }
}

function sanitizeProperties(value: unknown): PropertyValues | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const entries = Object.entries(value);
  if (entries.length > PropertyValidation.maxDefinitions) {
    return undefined;
  }

  const properties: PropertyValues = {};
  for (const [id, item] of entries) {
    const sanitized = sanitizePropertyValue(item);
    if (!idPattern.test(id) || sanitized === undefined) {
      return undefined;
    }
    properties[id] = sanitized;
  }
  return properties;
}

function sanitizeAction(value: unknown): AutomationAction | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (value.type === AutomationActionType.SetProperty) {
    const propertyValue = sanitizePropertyValue(value.value);
    if (
      typeof value.propertyId !== "string" ||
      !idPattern.test(value.propertyId) ||
      propertyValue === undefined
    ) {
      return undefined;
    }
    return {
      type: AutomationActionType.SetProperty,
      propertyId: value.propertyId,
      value: propertyValue,
    };
  }

  if (value.type === AutomationActionType.CreateDocument) {
    const { title, templateId, parentDocumentId } = value;
    const properties =
      value.properties === undefined || value.properties === null
        ? {}
        : sanitizeProperties(value.properties);

    if (
      typeof title !== "string" ||
      title.length > AutomationValidation.maxTitleLength ||
      !isOptionalUuid(templateId) ||
      !isOptionalUuid(parentDocumentId) ||
      !properties
    ) {
      return undefined;
    }
    return {
      type: AutomationActionType.CreateDocument,
      title: title.trim(),
      ...(templateId ? { templateId } : {}),
      ...(parentDocumentId ? { parentDocumentId } : {}),
      ...(Object.keys(properties).length ? { properties } : {}),
    };
  }

  return undefined;
}

function isOptionalUuid(value: unknown): value is string | undefined | null {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && uuidPattern.test(value))
  );
}

/**
 * Check the actions of an automation, dropping every key that is not part of
 * them.
 *
 * @param value the actions as they were received or stored.
 * @returns the actions, undefined if the list or one of its actions is not
 * valid.
 */
export function sanitizeAutomationActions(
  value: unknown
): AutomationAction[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > AutomationValidation.maxActions
  ) {
    return undefined;
  }

  const actions: AutomationAction[] = [];
  for (const item of value) {
    const action = sanitizeAction(item);
    if (!action) {
      return undefined;
    }
    actions.push(action);
  }
  return actions;
}

/**
 * Whether an action can follow a trigger. A schedule has no document that made
 * it run, so it cannot set a property.
 *
 * @param trigger the trigger of the automation.
 * @param action the action to check.
 * @returns true if the automation can have the action.
 */
export function isActionAllowed(
  trigger: AutomationTrigger,
  action: AutomationAction
): boolean {
  return (
    trigger.type !== AutomationTriggerType.Schedule ||
    action.type !== AutomationActionType.SetProperty
  );
}

interface ZonedParts {
  hour: number;
  weekday: number;
  day: number;
  daysInMonth: number;
}

function zonedParts(formatter: Intl.DateTimeFormat, date: Date): ZonedParts {
  const parts = new Map(
    formatter.formatToParts(date).map((part) => [part.type, part.value])
  );
  const year = Number(parts.get("year"));
  const month = Number(parts.get("month"));

  return {
    // Some runtimes format midnight as hour 24.
    hour: Number(parts.get("hour")) % 24,
    weekday: weekdays.indexOf(parts.get("weekday") ?? ""),
    day: Number(parts.get("day")),
    daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

function isScheduledHour(trigger: ScheduleTrigger, parts: ZonedParts): boolean {
  if (parts.hour !== trigger.hour) {
    return false;
  }
  if (trigger.interval === AutomationInterval.Weekly) {
    return parts.weekday === trigger.weekday;
  }
  if (trigger.interval === AutomationInterval.Monthly) {
    return parts.day === Math.min(trigger.dayOfMonth ?? 1, parts.daysInMonth);
  }
  return true;
}

/**
 * Find the next time that a schedule runs. Runs start on the hour. A local
 * hour that a change to summer time skips is not run on that day.
 *
 * @param trigger the schedule.
 * @param after the time that the run must come after.
 * @returns the start of the next run.
 */
export function nextScheduledRun(trigger: ScheduleTrigger, after: Date): Date {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: isValidTimezone(trigger.timezone) ? trigger.timezone : "UTC",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    weekday: "short",
  });

  // Time zones with an offset of a part of an hour start their hours between
  // the hours of UTC, so every quarter of an hour is tried.
  const step = hourMs / 4;
  const first = Math.floor(after.getTime() / step) * step + step;

  for (let i = 0; i < maxHoursAhead * 4; i++) {
    const candidate = new Date(first + i * step);
    const previous = new Date(candidate.getTime() - step);
    const parts = zonedParts(formatter, candidate);

    // Only the first quarter of the scheduled hour starts a run.
    if (
      isScheduledHour(trigger, parts) &&
      zonedParts(formatter, previous).hour !== parts.hour
    ) {
      return candidate;
    }
  }

  // Not reachable for a valid schedule, a day later keeps the schedule alive.
  return new Date(after.getTime() + 24 * hourMs);
}

/**
 * Fill in the title of a document that an automation creates.
 *
 * @param title the title with placeholders.
 * @param date the time of the run.
 * @param timezone the IANA time zone to show the date in.
 * @returns the title, with the date as YYYY-MM-DD in place of `{{date}}`.
 */
export function renderAutomationTitle(
  title: string,
  date: Date,
  timezone = "UTC"
): string {
  if (!title.includes(automationDatePlaceholder)) {
    return title;
  }
  const parts = new Map(
    new Intl.DateTimeFormat("en-US", {
      timeZone: isValidTimezone(timezone) ? timezone : "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );
  const formatted = `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;

  return title
    .split(automationDatePlaceholder)
    .join(formatted)
    .slice(0, AutomationValidation.maxTitleLength);
}

/**
 * List the properties whose value differs between two sets of values.
 *
 * @param previous the values before the change, if any.
 * @param current the values after the change, if any.
 * @returns the ids of the properties that were set, changed or cleared.
 */
export function changedPropertyIds(
  previous: PropertyValues | null | undefined,
  current: PropertyValues | null | undefined
): string[] {
  const before = previous ?? {};
  const after = current ?? {};

  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (id) => !isEqual(before[id] ?? null, after[id] ?? null)
  );
}

/**
 * Whether a change of property values makes a trigger fire.
 *
 * @param trigger the trigger of the automation.
 * @param changedIds the ids of the properties that changed.
 * @param values the property values of the document after the change.
 * @returns true if the trigger watches one of the properties and the new value
 * is the one that it waits for.
 */
export function matchesPropertyChange(
  trigger: AutomationTrigger,
  changedIds: string[],
  values: PropertyValues | null | undefined
): boolean {
  if (
    trigger.type !== AutomationTriggerType.PropertyChanged ||
    !changedIds.includes(trigger.propertyId)
  ) {
    return false;
  }
  if (trigger.to === undefined) {
    return true;
  }

  const value = values?.[trigger.propertyId] ?? null;
  if (Array.isArray(value) && Array.isArray(trigger.to)) {
    return isEqual([...value].sort(), [...trigger.to].sort());
  }
  return isEqual(value, trigger.to);
}
