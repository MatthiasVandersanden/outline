import { isEqual } from "es-toolkit";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import automationValidator, {
  toStoredActions,
} from "@server/commands/automationValidator";
import { Automation, Collection } from "@server/models";
import { authorize } from "@server/policies";
import { presentAutomation } from "@server/presenters";
import {
  AutomationActionsSchema,
  AutomationNameSchema,
  AutomationTriggerSchema,
} from "@server/routes/api/automations/schema";
import { sequelize } from "@server/storage/database";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import {
  error,
  success,
  buildAPIContext,
  getActorFromContext,
  withTracing,
} from "../util";

const triggerDescription =
  'What makes the automation run, one of: {"type":"propertyChanged","propertyId":"…","to":value} (to is optional, run only when the property becomes that value), {"type":"documentCreated"}, or {"type":"schedule","interval":"daily"|"weekly"|"monthly","hour":0-23,"weekday":0-6,"dayOfMonth":1-31,"timezone":"Europe/Brussels"} (weekday for weekly, dayOfMonth for monthly).';

const actionsDescription =
  'What the automation does, in order. Each is {"type":"setProperty","propertyId":"…","value":value} (sets a property of the document that made it run, null clears it; not available with a schedule trigger) or {"type":"createDocument","title":"Review {{date}}","templateId":"…","parentDocumentId":"…","properties":{…}} (creates a published document in the collection; templateId, parentDocumentId and properties are optional).';

/**
 * Registers automation-related MCP tools on the given server, filtered by the
 * OAuth scopes granted to the current token. An automation belongs to a
 * collection and acts as the user that defined it.
 *
 * @param server - the MCP server instance to register on.
 * @param scopes - the OAuth scopes granted to the access token.
 */
export function automationTools(server: McpServer, scopes: string[]) {
  if (AuthenticationHelper.canAccess("automations.list", scopes)) {
    server.registerTool(
      "list_automations",
      {
        title: "List automations",
        description:
          "Lists the automations of a collection: rules that set a property or create a document when a property changes, a document is published, or on a schedule. Only users that can manage the collection can see them.",
        annotations: {
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
          readOnlyHint: true,
        },
        inputSchema: z.object({
          collectionId: z
            .string()
            .describe("The collection to list the automations of."),
        }),
      },
      withTracing("list_automations", async ({ collectionId }, extra) => {
        try {
          const user = getActorFromContext(extra);
          const collection = await Collection.findByPk(collectionId, {
            userId: user.id,
            rejectOnEmpty: true,
          });

          // An automation names templates, documents and the user it acts as,
          // which is for those who manage the collection.
          authorize(user, "update", collection);

          const automations = await Automation.findAll({
            where: { collectionId: collection.id, teamId: user.teamId },
            order: [["createdAt", "ASC"]],
          });
          return success(automations.map(presentAutomation));
        } catch (message) {
          return error(message);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("automations.create", scopes)) {
    server.registerTool(
      "create_automation",
      {
        title: "Create automation",
        description:
          "Creates an automation in a collection. It runs as the current user, with their permissions, from now on and without further confirmation, so only create one that the user asked for. Read property ids from propertyDefinitions in list_collections.",
        annotations: {
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          collectionId: z
            .string()
            .describe("The collection that the automation belongs to."),
          name: AutomationNameSchema.describe("The name shown to users."),
          enabled: z
            .boolean()
            .optional()
            .describe("Whether the automation runs. Defaults to true."),
          trigger: AutomationTriggerSchema.describe(triggerDescription),
          actions: AutomationActionsSchema.describe(actionsDescription),
        }),
      },
      withTracing("create_automation", async (input, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.auth;

          const automation = await sequelize.transaction(
            async (transaction) => {
              ctx.transaction = transaction;

              const collection = await Collection.findByPk(input.collectionId, {
                userId: user.id,
                rejectOnEmpty: true,
                transaction,
              });
              authorize(user, "update", collection);

              const validated = await automationValidator(ctx, {
                collection,
                trigger: input.trigger,
                actions: input.actions,
              });
              return Automation.createWithCtx(ctx, {
                teamId: user.teamId,
                collectionId: collection.id,
                createdById: user.id,
                actorId: user.id,
                name: input.name,
                enabled: input.enabled ?? true,
                trigger: validated.trigger,
                actions: toStoredActions(validated.actions),
              });
            }
          );

          return success(presentAutomation(automation));
        } catch (message) {
          return error(message);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("automations.update", scopes)) {
    server.registerTool(
      "update_automation",
      {
        title: "Update automation",
        description:
          "Updates an automation. Only the fields provided change. Changing the trigger or the actions, or switching the automation back on, makes it run as the current user from then on.",
        annotations: {
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z.uuid().describe("The unique identifier of the automation."),
          name: AutomationNameSchema.optional().describe(
            "The name shown to users."
          ),
          enabled: z
            .boolean()
            .optional()
            .describe("Whether the automation runs."),
          trigger:
            AutomationTriggerSchema.optional().describe(triggerDescription),
          actions:
            AutomationActionsSchema.optional().describe(actionsDescription),
        }),
      },
      withTracing("update_automation", async (input, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.auth;

          const automation = await sequelize.transaction(
            async (transaction) => {
              ctx.transaction = transaction;

              const automation = await Automation.findOne({
                where: { id: input.id, teamId: user.teamId },
                transaction,
                lock: transaction.LOCK.NO_KEY_UPDATE,
                rejectOnEmpty: true,
              });
              const collection = await Collection.findByPk(
                automation.collectionId,
                { userId: user.id, rejectOnEmpty: true, transaction }
              );
              authorize(user, "update", collection);

              const isSwitchedOn =
                input.enabled === true && !automation.enabled;
              const isRedefined =
                (!!input.trigger &&
                  !isEqual(input.trigger, automation.trigger)) ||
                (!!input.actions &&
                  !isEqual(input.actions, automation.actions));

              // The automation acts as the user who decided what it does, or
              // who switched it back on, and it is checked with the
              // permissions of that user. This mirrors automations.update.
              if (isRedefined || isSwitchedOn) {
                const validated = await automationValidator(ctx, {
                  collection,
                  trigger: input.trigger ?? automation.trigger,
                  actions: input.actions ?? automation.actions,
                });
                automation.trigger = validated.trigger;
                automation.actions = toStoredActions(validated.actions);
                automation.actorId = user.id;
              }
              if (input.name !== undefined) {
                automation.name = input.name;
              }
              if (input.enabled !== undefined) {
                automation.enabled = input.enabled;
              }
              if (automation.enabled) {
                automation.disabledReason = null;
              }

              return automation.saveWithCtx(ctx);
            }
          );

          return success(presentAutomation(automation));
        } catch (message) {
          return error(message);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("automations.delete", scopes)) {
    server.registerTool(
      "delete_automation",
      {
        title: "Delete automation",
        description: "Deletes an automation. This cannot be undone.",
        annotations: {
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z.uuid().describe("The unique identifier of the automation."),
        }),
      },
      withTracing("delete_automation", async ({ id }, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.auth;

          await sequelize.transaction(async (transaction) => {
            ctx.transaction = transaction;

            const automation = await Automation.findOne({
              where: { id, teamId: user.teamId },
              transaction,
              lock: transaction.LOCK.NO_KEY_UPDATE,
              rejectOnEmpty: true,
            });
            const collection = await Collection.findByPk(
              automation.collectionId,
              { userId: user.id, rejectOnEmpty: true, transaction }
            );
            authorize(user, "update", collection);

            await automation.destroyWithCtx(ctx);
          });

          return success({ success: true });
        } catch (message) {
          return error(message);
        }
      })
    );
  }
}
