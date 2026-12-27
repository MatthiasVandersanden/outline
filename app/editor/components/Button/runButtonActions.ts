import type { PropertyDefinition, PropertyValues } from "@shared/types";
import type { ButtonAction } from "@shared/utils/button";
import {
  ButtonActionType,
  ButtonParent,
  isButtonActionComplete,
  resolveButtonValues,
} from "@shared/utils/button";

/** What the user who clicks a button is allowed to do. */
export interface ButtonAbilities {
  /** Whether the user can change the content of the document. */
  canEdit: boolean;
  /** Whether the user can set properties of the document. */
  canSetProperties: boolean;
  /** Whether the user can create a document nested in the document. */
  canCreateChild: boolean;
  /** Whether the user can create a document at the root of the collection. */
  canCreateInCollection: boolean;
}

/** A document that a button creates. */
export interface ButtonNewDocument {
  /** The id of the template to create the document from, if any. */
  templateId?: string;
  /** The title, undefined to use the title of the template. */
  title?: string;
  /** Where the document is created. */
  parent: ButtonParent;
  /** The property values of the document. */
  properties: PropertyValues;
}

/** The effects that the steps of a button have on the app. */
export interface ButtonRunContext {
  /** The properties of the collection of the document, as they are now. */
  definitions: PropertyDefinition[];
  /** Inserts the content of a template below the button. */
  insertTemplate: (templateId: string) => Promise<void>;
  /** Creates a document and returns the path that opens it. */
  createDocument: (document: ButtonNewDocument) => Promise<string>;
  /** Sets property values on the document that contains the button. */
  setProperties: (values: PropertyValues) => Promise<void>;
  /** Opens a link in a new tab. */
  openLink: (href: string) => void;
  /** Opens a document of the app. */
  openDocument: (path: string) => void;
}

function isAllowed(action: ButtonAction, abilities: ButtonAbilities): boolean {
  switch (action.type) {
    case ButtonActionType.InsertTemplate:
      return abilities.canEdit;
    case ButtonActionType.CreateDocument:
      return action.parent === ButtonParent.Current
        ? abilities.canCreateChild
        : abilities.canCreateInCollection;
    case ButtonActionType.SetProperties:
      return abilities.canSetProperties;
    case ButtonActionType.OpenLink:
      return true;
  }
}

/**
 * The steps of a button that will run: those that have everything they need.
 *
 * @param actions the steps of the button.
 * @returns the steps that are complete.
 */
export function runnableActions(actions: ButtonAction[]): ButtonAction[] {
  return actions.filter(isButtonActionComplete);
}

/**
 * Find the first step of a button that the user is not allowed to run. A
 * button with such a step does not run at all, so that it never does half
 * of its work.
 *
 * @param actions the steps of the button.
 * @param abilities what the user is allowed to do.
 * @returns the step that is not allowed, undefined if all are.
 */
export function blockedAction(
  actions: ButtonAction[],
  abilities: ButtonAbilities
): ButtonAction | undefined {
  return runnableActions(actions).find(
    (action) => !isAllowed(action, abilities)
  );
}

/**
 * Run the steps of a button in order, except that links open first, while
 * the browser still treats the click as the reason. The stored values are checked against
 * the current properties first, because the document that stores them can be
 * changed by any of its editors. Nothing runs if a value is not valid.
 *
 * @param actions the steps of the button.
 * @param context the effects that the steps have on the app.
 * @returns a promise that resolves when all steps have run.
 * @throws {Error} if a value does not fit its property, or a step fails. The
 * steps before the one that failed are not undone.
 */
export async function runButtonActions(
  actions: ButtonAction[],
  context: ButtonRunContext
): Promise<void> {
  const steps = runnableActions(actions).map((action) => {
    switch (action.type) {
      case ButtonActionType.CreateDocument:
        return {
          ...action,
          properties: resolveButtonValues(
            context.definitions,
            action.properties
          ),
        };
      case ButtonActionType.SetProperties:
        return {
          ...action,
          values: resolveButtonValues(context.definitions, action.values),
        };
      default:
        return action;
    }
  });

  // A browser only lets a click open a tab until the first wait.
  for (const step of steps) {
    if (step.type === ButtonActionType.OpenLink) {
      context.openLink(step.href);
    }
  }

  for (const step of steps) {
    switch (step.type) {
      case ButtonActionType.InsertTemplate:
        if (step.templateId) {
          await context.insertTemplate(step.templateId);
        }
        break;

      case ButtonActionType.CreateDocument: {
        const path = await context.createDocument({
          templateId: step.templateId ?? undefined,
          title: step.title.trim() || (step.templateId ? undefined : ""),
          parent: step.parent,
          properties: step.properties,
        });
        if (step.open) {
          context.openDocument(path);
        }
        break;
      }

      case ButtonActionType.SetProperties:
        if (Object.keys(step.values).length) {
          await context.setProperties(step.values);
        }
        break;

      case ButtonActionType.OpenLink:
        break;
    }
  }
}
