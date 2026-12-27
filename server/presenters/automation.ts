import type { Automation } from "@server/models";

/**
 * Formats an automation for an API response.
 *
 * @param automation the automation.
 * @returns the public fields of the automation.
 */
export default function presentAutomation(automation: Automation) {
  return {
    id: automation.id,
    collectionId: automation.collectionId,
    name: automation.name,
    enabled: automation.enabled,
    trigger: automation.trigger,
    actions: automation.actions,
    disabledReason: automation.disabledReason,
    lastRunAt: automation.lastRunAt,
    nextRunAt: automation.nextRunAt,
    createdById: automation.createdById,
    actorId: automation.actorId,
    createdAt: automation.createdAt,
    updatedAt: automation.updatedAt,
  };
}
