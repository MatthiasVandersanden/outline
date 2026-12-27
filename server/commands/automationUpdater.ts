import { isEqual } from "es-toolkit";
import type { AutomationAction, AutomationTrigger } from "@shared/types";
import { Automation, Collection } from "@server/models";
import { authorize } from "@server/policies";
import type { Context } from "@server/types";
import automationValidator, { toStoredActions } from "./automationValidator";

interface Props {
  /** The id of the automation to change. */
  id: string;
  /** The new name, if it changes. */
  name?: string;
  /** Whether the automation runs, if that changes. */
  enabled?: boolean;
  /** The new trigger, if it changes. */
  trigger?: AutomationTrigger;
  /** The new actions, if they change. */
  actions?: AutomationAction[];
}

/**
 * Changes an automation, for the API and for MCP alike. The user must be
 * allowed to update the collection of the automation. An automation acts as
 * the user who decided what it does, or who switched it back on, so in those
 * cases it is checked with the permissions of the user and that user becomes
 * its actor.
 *
 * @param ctx the request context, with a transaction.
 * @param props the id of the automation and the fields to change.
 * @returns the automation as saved.
 * @throws {AuthorizationError} if the user cannot update the collection.
 * @throws {ValidationError} if the trigger or the actions are not valid.
 */
export default async function automationUpdater(
  ctx: Context,
  { id, name, enabled, trigger, actions }: Props
): Promise<Automation> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  const automation = await Automation.findOne({
    where: { id, teamId: user.teamId },
    transaction,
    lock: transaction ? transaction.LOCK.NO_KEY_UPDATE : undefined,
    rejectOnEmpty: true,
  });
  const collection = await Collection.findByPkWithCtx(
    ctx,
    automation.collectionId
  );
  authorize(user, "update", collection);

  const isSwitchedOn = enabled === true && !automation.enabled;
  const isRedefined =
    (!!trigger && !isEqual(trigger, automation.trigger)) ||
    (!!actions && !isEqual(actions, automation.actions));

  if (isRedefined || isSwitchedOn) {
    const validated = await automationValidator(ctx, {
      collection,
      trigger: trigger ?? automation.trigger,
      actions: actions ?? automation.actions,
    });
    automation.trigger = validated.trigger;
    automation.actions = toStoredActions(validated.actions);
    automation.actorId = user.id;
  }
  if (name !== undefined) {
    automation.name = name;
  }
  if (enabled !== undefined) {
    automation.enabled = enabled;
  }
  if (automation.enabled) {
    automation.disabledReason = null;
  }

  return automation.saveWithCtx(ctx);
}
