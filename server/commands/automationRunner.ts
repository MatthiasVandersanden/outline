import { AuthenticationType, AutomationDisabledReason } from "@shared/types";
import {
  AutomationActionType,
  AutomationTriggerType,
  type AutomationTrigger,
} from "@shared/types";
import { renderAutomationTitle } from "@shared/utils/automations";
import { toError } from "@shared/utils/error";
import { Hour } from "@shared/utils/time";
import { createContext } from "@server/context";
import Logger from "@server/logging/Logger";
import { Automation, Collection, Document, User } from "@server/models";
import { authorize } from "@server/policies";
import { sequelize } from "@server/storage/database";
import Redis from "@server/storage/redis";
import { RedisPrefixHelper } from "@server/utils/RedisPrefixHelper";
import type { Context } from "@server/types";
import automationValidator, {
  type ResolvedAutomationAction,
} from "./automationValidator";
import documentCreator from "./documentCreator";
import documentUpdater from "./documentUpdater";

interface Props {
  /** The automation to run. */
  automation: Automation;
  /** The id of the document that made the automation run, if one did. */
  documentId?: string;
  /** The IP address to record on the changes. */
  ip?: string | null;
  /** The time of the run. */
  now?: Date;
}

function timezoneOf(trigger: AutomationTrigger): string {
  return trigger.type === AutomationTriggerType.Schedule
    ? trigger.timezone
    : "UTC";
}

function statusOf(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null || !("status" in err)) {
    return undefined;
  }
  return typeof err.status === "number" ? err.status : undefined;
}

function disabledReasonFor(err: unknown): AutomationDisabledReason | undefined {
  switch (statusOf(err)) {
    case 403:
      return AutomationDisabledReason.Permission;
    case 400:
    case 404:
      return AutomationDisabledReason.Invalid;
    default:
      return undefined;
  }
}

async function disable(
  automation: Automation,
  reason: AutomationDisabledReason
) {
  Logger.info("task", "Disabling an automation that can no longer run", {
    automationId: automation.id,
    reason,
  });
  await automation.update({ enabled: false, disabledReason: reason });
}

async function perform(
  ctx: Context,
  automation: Automation,
  action: ResolvedAutomationAction,
  document: Document | null,
  now: Date
) {
  const { user } = ctx.auth;

  if (action.type === AutomationActionType.SetProperty) {
    // An action on the triggering document has nothing to do when the
    // document is gone or has left the collection.
    if (!document) {
      return;
    }
    authorize(user, "update", document);
    await documentUpdater(ctx, {
      document,
      properties: { [action.propertyId]: action.value },
    });
    return;
  }

  const title = renderAutomationTitle(
    action.title,
    now,
    timezoneOf(automation.trigger)
  );
  if (!(await takeDocumentBudget(automation.collectionId))) {
    Logger.warn("An automation created no document, the hourly limit is hit", {
      automationId: automation.id,
      collectionId: automation.collectionId,
    });
    return;
  }

  const created = await documentCreator(ctx, {
    title: title || undefined,
    template: action.template,
    collectionId: automation.collectionId,
    parentDocumentId: action.parentDocument?.id,
    publish: true,
  });

  if (action.properties) {
    await documentUpdater(ctx, {
      document: created,
      properties: action.properties,
    });
  }
}

/**
 * Runs the actions of an automation as the user that the automation acts as.
 * All actions happen in one transaction. Before they run, the automation is
 * checked again with the permissions that the user has now. An automation that
 * the user may no longer run, or that refers to something that is gone, is
 * switched off with the reason. Changes carry the automation authentication
 * type, which keeps them from triggering automations again.
 *
 * @param props the automation, the triggering document and the time.
 * @returns true if the actions ran, false if the automation was switched off.
 * @throws when an action fails for a reason that may pass, so that the caller
 * can try again.
 */
export default async function automationRunner({
  automation,
  documentId,
  ip,
  now = new Date(),
}: Props): Promise<boolean> {
  const actor = automation.actorId
    ? await User.scope("withTeam").findByPk(automation.actorId)
    : null;

  if (!actor || actor.isSuspended) {
    await disable(automation, AutomationDisabledReason.Permission);
    return false;
  }

  try {
    await sequelize.transaction(async (transaction) => {
      const ctx = createContext({
        user: actor,
        authType: AuthenticationType.AUTOMATION,
        ip,
        transaction,
      });
      const collection = await Collection.findByPkWithCtx(
        ctx,
        automation.collectionId
      );
      authorize(actor, "read", collection);

      const { actions } = await automationValidator(ctx, {
        collection,
        trigger: automation.trigger,
        actions: automation.actions,
      });
      const found = documentId
        ? await Document.findByPkWithCtx(ctx, documentId)
        : null;
      const document =
        found?.isActive && found.collectionId === collection.id ? found : null;

      for (const action of actions) {
        await perform(ctx, automation, action, document, now);
      }
    });
  } catch (err) {
    const reason = disabledReasonFor(err);
    if (!reason) {
      throw err;
    }
    Logger.warn("An automation failed and is switched off", {
      automationId: automation.id,
      error: toError(err).message,
    });
    await disable(automation, reason);
    return false;
  }

  // The time of the run is bookkeeping, it is not a change by a user.
  await Automation.update(
    { lastRunAt: now },
    { where: { id: automation.id }, hooks: false, silent: true }
  );
  return true;
}

/** The documents that the automations of one collection create in an hour. */
const maxDocumentsPerHour = 100;

/**
 * Count a document that an automation is about to create in a collection.
 *
 * @param collectionId the id of the collection.
 * @returns false if the collection has used up its documents for this hour.
 */
async function takeDocumentBudget(collectionId: string): Promise<boolean> {
  const key = RedisPrefixHelper.getAutomationDocumentsKey(collectionId);
  const created = await Redis.ephemeralClient.incr(key);
  if (created === 1) {
    await Redis.ephemeralClient.expire(key, Hour.seconds);
  }
  return created <= maxDocumentsPerHour;
}
