import { z } from "zod";
import type { AutomationAction, AutomationTrigger } from "@shared/types";
import {
  sanitizeAutomationActions,
  sanitizeAutomationTrigger,
} from "@shared/utils/automations";
import { AutomationValidation } from "@shared/validations";
import { BaseSchema } from "../schema";

/** The name of an automation. */
export const AutomationNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(AutomationValidation.maxNameLength);

/**
 * The trigger of an automation. The shape of triggers and actions is defined
 * once, in the shared sanitizer, which also drops unknown keys.
 */
export const AutomationTriggerSchema = z
  .record(z.string(), z.json())
  .transform((value, ctx): AutomationTrigger => {
    const trigger = sanitizeAutomationTrigger(value);
    if (!trigger) {
      ctx.issues.push({
        code: "custom",
        message: "is not a valid trigger",
        input: value,
      });
      return z.NEVER;
    }
    return trigger;
  });

/** The actions of an automation, in the order in which they run. */
export const AutomationActionsSchema = z
  .array(z.record(z.string(), z.json()))
  .min(1)
  .max(AutomationValidation.maxActions)
  .transform((value, ctx): AutomationAction[] => {
    const actions = sanitizeAutomationActions(value);
    if (!actions) {
      ctx.issues.push({
        code: "custom",
        message: "has an action that is not valid",
        input: value,
      });
      return z.NEVER;
    }
    return actions;
  });

export const AutomationsListSchema = BaseSchema.extend({
  body: z.object({
    /** The collection to list the automations of. */
    collectionId: z.uuid(),
  }),
});

export type AutomationsListReq = z.infer<typeof AutomationsListSchema>;

export const AutomationsCreateSchema = BaseSchema.extend({
  body: z.object({
    /** The collection that the automation belongs to. */
    collectionId: z.uuid(),
    /** The name shown to users. */
    name: AutomationNameSchema,
    /** Whether the automation runs, true by default. */
    enabled: z.boolean().optional(),
    /** What makes the automation run. */
    trigger: AutomationTriggerSchema,
    /** What the automation does, in order. */
    actions: AutomationActionsSchema,
  }),
});

export type AutomationsCreateReq = z.infer<typeof AutomationsCreateSchema>;

export const AutomationsUpdateSchema = BaseSchema.extend({
  body: z.object({
    id: z.uuid(),
    /** The name shown to users. */
    name: AutomationNameSchema.optional(),
    /** Whether the automation runs. */
    enabled: z.boolean().optional(),
    /** What makes the automation run. */
    trigger: AutomationTriggerSchema.optional(),
    /** What the automation does, in order. */
    actions: AutomationActionsSchema.optional(),
  }),
});

export type AutomationsUpdateReq = z.infer<typeof AutomationsUpdateSchema>;

export const AutomationsDeleteSchema = BaseSchema.extend({
  body: z.object({
    id: z.uuid(),
  }),
});

export type AutomationsDeleteReq = z.infer<typeof AutomationsDeleteSchema>;
