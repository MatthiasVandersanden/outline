import type { PropertyValue, PropertyValues } from "./properties";

/** What makes an automation run. */
export enum AutomationTriggerType {
  /** A property of a document in the collection changes. */
  PropertyChanged = "propertyChanged",
  /** A document is published in the collection. */
  DocumentCreated = "documentCreated",
  /** A point in time comes, again and again. */
  Schedule = "schedule",
}

/** How often a scheduled automation runs. */
export enum AutomationInterval {
  Daily = "daily",
  Weekly = "weekly",
  Monthly = "monthly",
}

/** What an automation does when it runs. */
export enum AutomationActionType {
  /** Set a property of the document that made the automation run. */
  SetProperty = "setProperty",
  /** Create a document in the collection. */
  CreateDocument = "createDocument",
}

/** Why the server switched an automation off. */
export enum AutomationDisabledReason {
  /** The user that the automation runs as may no longer do its actions. */
  Permission = "permission",
  /** A property, template or document that the automation uses is gone. */
  Invalid = "invalid",
}

/** Runs when a property changes. */
export interface PropertyChangedTrigger {
  type: AutomationTriggerType.PropertyChanged;
  /** The id of the property to watch. */
  propertyId: string;
  /** Run only when the property becomes this value, if given. */
  to?: PropertyValue;
}

/** Runs when a document is published in the collection. */
export interface DocumentCreatedTrigger {
  type: AutomationTriggerType.DocumentCreated;
}

/** Runs at a set hour of every day, week or month. */
export interface ScheduleTrigger {
  type: AutomationTriggerType.Schedule;
  /** How often the automation runs. */
  interval: AutomationInterval;
  /** The hour of the day in the time zone, 0 to 23. */
  hour: number;
  /** The day of the week for a weekly schedule, 0 (Sunday) to 6. */
  weekday?: number;
  /**
   * The day of the month for a monthly schedule, 1 to 31. A month that is
   * shorter runs on its last day.
   */
  dayOfMonth?: number;
  /** The IANA time zone that the hour and the day are in. */
  timezone: string;
}

/** The trigger of an automation. */
export type AutomationTrigger =
  | PropertyChangedTrigger
  | DocumentCreatedTrigger
  | ScheduleTrigger;

/** Sets a property of the document that made the automation run. */
export interface SetPropertyAction {
  type: AutomationActionType.SetProperty;
  /** The id of the property to set. */
  propertyId: string;
  /** The value to set, null clears the property. */
  value: PropertyValue;
}

/** Creates a published document in the collection. */
export interface CreateDocumentAction {
  type: AutomationActionType.CreateDocument;
  /**
   * The title of the document. `{{date}}` is replaced by the date of the run.
   * An empty title takes the title of the template.
   */
  title: string;
  /** The id of the template to create the document from, if any. */
  templateId?: string;
  /** The id of the document to nest the new document in, if any. */
  parentDocumentId?: string;
  /** Property values of the new document, by property id. */
  properties?: PropertyValues;
}

/** One action of an automation. */
export type AutomationAction = SetPropertyAction | CreateDocumentAction;
