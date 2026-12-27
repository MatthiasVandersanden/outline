import { AuthenticationType, AutomationTriggerType } from "@shared/types";
import {
  changedPropertyIds,
  matchesPropertyChange,
} from "@shared/utils/automations";
import { toError } from "@shared/utils/error";
import automationRunner from "@server/commands/automationRunner";
import Logger from "@server/logging/Logger";
import { Automation } from "@server/models";
import type { DocumentEvent, Event } from "@server/types";
import BaseProcessor from "./BaseProcessor";

type TriggeringEvent = DocumentEvent & { collectionId?: string };

function isTriggeringEvent(event: Event): event is TriggeringEvent {
  return (
    event.name === "documents.update" || event.name === "documents.publish"
  );
}

/**
 * Runs the automations of a collection when a document in it is published or
 * one of its properties changes. Changes that an automation made are skipped,
 * so automations cannot trigger each other or themselves.
 */
export default class AutomationsProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.update",
    "documents.publish",
  ];

  /**
   * Skips the events that cannot trigger an automation, which is nearly all
   * updates of a document.
   *
   * @param event the event about to be queued.
   * @returns true if the event may trigger an automation.
   */
  static async shouldQueue(event: Event): Promise<boolean> {
    if (
      !isTriggeringEvent(event) ||
      !event.collectionId ||
      event.authType === AuthenticationType.AUTOMATION
    ) {
      return false;
    }
    if (event.name === "documents.publish") {
      return true;
    }
    return (
      changedPropertyIds(
        event.changes?.previous.properties,
        event.changes?.attributes.properties
      ).length > 0
    );
  }

  async perform(event: Event) {
    if (
      !isTriggeringEvent(event) ||
      !event.collectionId ||
      !(await AutomationsProcessor.shouldQueue(event))
    ) {
      return;
    }

    const isPublish = event.name === "documents.publish";
    const automations = await Automation.findEnabled(
      event.collectionId,
      isPublish
        ? AutomationTriggerType.DocumentCreated
        : AutomationTriggerType.PropertyChanged
    );

    // The event holds the new values of the properties that changed.
    const current = event.changes?.attributes.properties;
    const changedIds = changedPropertyIds(
      event.changes?.previous.properties,
      current
    );

    for (const automation of automations) {
      if (
        !isPublish &&
        !matchesPropertyChange(automation.trigger, changedIds, current)
      ) {
        continue;
      }

      // A failure is not thrown, a retry of the job would run the automations
      // that already ran a second time.
      try {
        await automationRunner({
          automation,
          documentId: event.documentId,
          ip: event.ip,
        });
      } catch (err) {
        Logger.error("Failed to run an automation", toError(err), {
          automationId: automation.id,
          documentId: event.documentId,
        });
      }
    }
  }
}
