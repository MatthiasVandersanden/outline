import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type {
  AutomationAction,
  AutomationTrigger,
  PropertyDefinition,
} from "@shared/types";
import {
  AutomationActionType,
  AutomationInterval,
  AutomationTriggerType,
} from "@shared/types";
import type Automation from "~/models/Automation";

/**
 * Describes automations in a sentence, such as "When Status changes: set
 * Reviewed".
 *
 * @param definitions the properties of the collection of the automations.
 * @returns a function that describes one automation.
 */
export function useAutomationSummary(
  definitions: PropertyDefinition[]
): (automation: Automation) => string {
  const { t } = useTranslation();

  return useCallback(
    (automation: Automation) => {
      const nameOf = (propertyId: string) =>
        definitions.find((definition) => definition.id === propertyId)?.name ??
        t("a deleted property");

      const describeTrigger = (trigger: AutomationTrigger) => {
        switch (trigger.type) {
          case AutomationTriggerType.PropertyChanged:
            return t("When {{ property }} changes", {
              property: nameOf(trigger.propertyId),
            });
          case AutomationTriggerType.DocumentCreated:
            return t("When a document is published");
          case AutomationTriggerType.Schedule:
            return trigger.interval === AutomationInterval.Daily
              ? t("Every day")
              : trigger.interval === AutomationInterval.Weekly
                ? t("Every week")
                : t("Every month");
          default:
            return "";
        }
      };

      const describeAction = (action: AutomationAction) =>
        action.type === AutomationActionType.SetProperty
          ? t("set {{ property }}", { property: nameOf(action.propertyId) })
          : t("create a document");

      return `${describeTrigger(automation.trigger)}: ${automation.actions
        .map(describeAction)
        .join(", ")}`;
    },
    [t, definitions]
  );
}
