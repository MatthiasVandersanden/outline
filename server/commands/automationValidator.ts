import type {
  AutomationAction,
  AutomationTrigger,
  CreateDocumentAction,
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "@shared/types";
import { AutomationActionType, AutomationTriggerType } from "@shared/types";
import { isActionAllowed } from "@shared/utils/automations";
import {
  isEditableType,
  normalizePropertyValue,
} from "@shared/utils/properties";
import { ValidationError } from "@server/errors";
import type { Collection } from "@server/models";
import { Document, Template } from "@server/models";
import { authorize } from "@server/policies";
import type { Context } from "@server/types";

interface Props {
  /** The collection of the automation, loaded for the acting user. */
  collection: Collection;
  /** The trigger of the automation. */
  trigger: AutomationTrigger;
  /** The actions of the automation. */
  actions: AutomationAction[];
}

/** A create action with the template and the parent that it refers to. */
export interface ResolvedCreateDocumentAction extends CreateDocumentAction {
  /** The template to create the document from, if the action has one. */
  template: Template | null;
  /** The document to nest the new document in, if the action has one. */
  parentDocument: Document | null;
}

/** An action whose references are loaded and checked. */
export type ResolvedAutomationAction =
  | Exclude<AutomationAction, CreateDocumentAction>
  | ResolvedCreateDocumentAction;

interface Result {
  /** The trigger with normalized values. */
  trigger: AutomationTrigger;
  /** The actions with normalized values and loaded references. */
  actions: ResolvedAutomationAction[];
}

type Definitions = Map<string, PropertyDefinition>;

function normalize(
  definitions: Definitions,
  propertyId: string,
  value: PropertyValue
): PropertyValue {
  const definition = definitions.get(propertyId);
  if (!definition) {
    throw ValidationError(`The property ${propertyId} does not exist`);
  }
  const result = normalizePropertyValue(definition, value);
  if (!result.ok) {
    throw ValidationError(result.message);
  }
  return result.value;
}

function normalizeTrigger(
  definitions: Definitions,
  trigger: AutomationTrigger
): AutomationTrigger {
  if (trigger.type !== AutomationTriggerType.PropertyChanged) {
    return trigger;
  }
  const definition = definitions.get(trigger.propertyId);
  if (!definition) {
    throw ValidationError(`The property ${trigger.propertyId} does not exist`);
  }

  // A calculated value is not stored, so its changes cannot be seen.
  if (!isEditableType(definition.type)) {
    throw ValidationError(
      `${definition.name} is calculated and cannot be watched`
    );
  }
  if (trigger.to === undefined) {
    return trigger;
  }
  return {
    ...trigger,
    to: normalize(definitions, trigger.propertyId, trigger.to),
  };
}

async function resolveCreateDocument(
  ctx: Context,
  collection: Collection,
  definitions: Definitions,
  action: CreateDocumentAction
): Promise<ResolvedCreateDocumentAction> {
  const { user } = ctx.auth;
  let template: Template | null = null;

  if (action.templateId) {
    template = await Template.findByPkWithCtx(ctx, action.templateId);
    if (!template) {
      throw ValidationError("The template does not exist");
    }
    authorize(user, "read", template);
  } else if (!action.title) {
    throw ValidationError("A document without a template needs a title");
  }

  let parentDocument: Document | null = null;

  if (action.parentDocumentId) {
    parentDocument = await Document.findByPkWithCtx(
      ctx,
      action.parentDocumentId
    );
    if (
      !parentDocument ||
      parentDocument.collectionId !== collection.id ||
      !parentDocument.isActive
    ) {
      throw ValidationError(
        "The parent document must be an active document of the collection"
      );
    }
    authorize(user, "createChildDocument", parentDocument, { collection });
  } else {
    authorize(user, "createDocument", collection);
  }

  const properties: PropertyValues = {};
  for (const [id, value] of Object.entries(action.properties ?? {})) {
    const normalized = normalize(definitions, id, value);
    if (normalized !== null) {
      properties[id] = normalized;
    }
  }

  return {
    type: action.type,
    title: action.title,
    ...(template ? { templateId: template.id } : {}),
    ...(parentDocument ? { parentDocumentId: parentDocument.id } : {}),
    ...(Object.keys(properties).length ? { properties } : {}),
    template,
    parentDocument,
  };
}

/**
 * Checks the trigger and the actions of an automation against the collection
 * and against what the acting user may do: every property must exist and take
 * the given value, and the user must be able to read the template and to
 * create documents where the actions create them. It runs when an automation
 * is saved, and again each time that the automation runs.
 *
 * @param ctx the context of the acting user.
 * @param props the collection, the trigger and the actions.
 * @returns the trigger and the actions with normalized values.
 * @throws ValidationError when a reference does not exist or a value does not
 * fit its property.
 * @throws AuthorizationError when the user may not do one of the actions.
 */
export default async function automationValidator(
  ctx: Context,
  { collection, trigger, actions }: Props
): Promise<Result> {
  const definitions: Definitions = new Map(
    (collection.propertyDefinitions ?? []).map((d) => [d.id, d])
  );
  const resolved: ResolvedAutomationAction[] = [];

  for (const action of actions) {
    if (!isActionAllowed(trigger, action)) {
      throw ValidationError(
        "A scheduled automation cannot set a property of a document"
      );
    }

    if (action.type === AutomationActionType.SetProperty) {
      resolved.push({
        ...action,
        value: normalize(definitions, action.propertyId, action.value),
      });
      continue;
    }

    resolved.push(
      await resolveCreateDocument(ctx, collection, definitions, action)
    );
  }

  return { trigger: normalizeTrigger(definitions, trigger), actions: resolved };
}

/**
 * Removes the loaded references of actions, leaving what is stored.
 *
 * @param actions the checked actions.
 * @returns the actions as they are saved on the automation.
 */
export function toStoredActions(
  actions: ResolvedAutomationAction[]
): AutomationAction[] {
  return actions.map((action) => {
    if (action.type !== AutomationActionType.CreateDocument) {
      return action;
    }
    const { template: _template, parentDocument: _parent, ...stored } = action;
    return stored;
  });
}
