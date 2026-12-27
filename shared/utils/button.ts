import type {
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "../types";
import { DocumentValidation, PropertyValidation } from "../validations";
import { isUrlValue, normalizePropertyValue } from "./properties";

/** What a button block can do when it is clicked. */
export enum ButtonActionType {
  /** Insert the content of a template below the button. */
  InsertTemplate = "insertTemplate",
  /** Create a document, optionally from a template. */
  CreateDocument = "createDocument",
  /** Set property values on the document that contains the button. */
  SetProperties = "setProperties",
  /** Open a link in a new tab. */
  OpenLink = "openLink",
}

/** Where a button creates a document. */
export enum ButtonParent {
  /** Nested in the document that contains the button. */
  Current = "current",
  /** At the root of the collection. */
  Collection = "collection",
}

/** Inserts the content of a template below the button. */
export interface InsertTemplateAction {
  type: ButtonActionType.InsertTemplate;
  /** The id of the template, null until one is chosen. */
  templateId: string | null;
}

/** Creates a document. */
export interface CreateDocumentAction {
  type: ButtonActionType.CreateDocument;
  /** The id of the template to create the document from, if any. */
  templateId: string | null;
  /** The title of the document. Empty uses the title of the template. */
  title: string;
  /** Where the document is created. */
  parent: ButtonParent;
  /** The property values of the document, by property id. */
  properties: PropertyValues;
  /** Whether the document is opened after it is created. */
  open: boolean;
}

/** Sets property values on the document that contains the button. */
export interface SetPropertiesAction {
  type: ButtonActionType.SetProperties;
  /** The values by property id. */
  values: PropertyValues;
}

/** Opens a link in a new tab. */
export interface OpenLinkAction {
  type: ButtonActionType.OpenLink;
  /** The address to open. */
  href: string;
}

/** One step of a button block. */
export type ButtonAction =
  | InsertTemplateAction
  | CreateDocumentAction
  | SetPropertiesAction
  | OpenLinkAction;

/** The attributes of a button block. */
export interface ButtonAttrs {
  /** The text on the button. */
  label: string;
  /** The color of the button as hex, null for the accent color. */
  color: string | null;
  /** The steps that run in order when the button is clicked. */
  actions: ButtonAction[];
}

/** The limits of a button block. */
export const ButtonValidation = {
  /** The maximum length of the text on a button */
  maxLabelLength: 64,

  /** The maximum number of steps of a button */
  maxActions: 10,
};

const idPattern = /^[A-Za-z0-9_-]{1,36}$/;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const colorPattern = /^#[0-9a-f]{6}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

const uuidOrNull = (value: unknown): string | null =>
  typeof value === "string" && uuidPattern.test(value) ? value : null;

/**
 * Keep a stored property value if it has one of the shapes that a value can
 * have. Null is kept: it clears the property. Whether it fits the type of its property is checked when the button
 * is clicked, because the property can change in the meantime.
 */
function sanitizeValue(value: unknown): PropertyValue | undefined {
  if (value === null) {
    return null;
  }
  if (typeof value === "string") {
    return value.slice(0, PropertyValidation.maxTextLength);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter(
        (item): item is string =>
          typeof item === "string" &&
          item.length <= PropertyValidation.maxNameLength
      )
      .slice(0, PropertyValidation.maxItems);
  }
  return undefined;
}

function sanitizeValues(value: unknown): PropertyValues {
  if (!isRecord(value)) {
    return {};
  }
  const values: PropertyValues = {};

  for (const [id, item] of Object.entries(value).slice(
    0,
    PropertyValidation.maxDefinitions
  )) {
    const sanitized = sanitizeValue(item);
    if (idPattern.test(id) && sanitized !== undefined) {
      values[id] = sanitized;
    }
  }
  return values;
}

function sanitizeAction(value: unknown): ButtonAction | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  switch (value.type) {
    case ButtonActionType.InsertTemplate:
      return {
        type: ButtonActionType.InsertTemplate,
        templateId: uuidOrNull(value.templateId),
      };
    case ButtonActionType.CreateDocument:
      return {
        type: ButtonActionType.CreateDocument,
        templateId: uuidOrNull(value.templateId),
        title: text(value.title, DocumentValidation.maxTitleLength),
        parent:
          value.parent === ButtonParent.Collection
            ? ButtonParent.Collection
            : ButtonParent.Current,
        properties: sanitizeValues(value.properties),
        open: value.open === true,
      };
    case ButtonActionType.SetProperties:
      return {
        type: ButtonActionType.SetProperties,
        values: sanitizeValues(value.values),
      };
    case ButtonActionType.OpenLink: {
      const href = text(value.href, PropertyValidation.maxTextLength).trim();
      return {
        type: ButtonActionType.OpenLink,
        href: !href || isUrlValue(href) ? href : "",
      };
    }
    default:
      return undefined;
  }
}

/**
 * Create a step of a button with nothing configured yet.
 *
 * @param type what the step does.
 * @returns the step.
 */
export function createButtonAction(type: ButtonActionType): ButtonAction {
  switch (type) {
    case ButtonActionType.InsertTemplate:
      return { type, templateId: null };
    case ButtonActionType.CreateDocument:
      return {
        type,
        templateId: null,
        title: "",
        parent: ButtonParent.Current,
        properties: {},
        open: false,
      };
    case ButtonActionType.SetProperties:
      return { type, values: {} };
    case ButtonActionType.OpenLink:
      return { type, href: "" };
  }
}

/**
 * Check the attributes of a button block. The attributes come from the
 * document, which any editor of the document can change, so every part that
 * is not valid is dropped or replaced by its default.
 *
 * @param value the attributes as they are stored.
 * @returns valid attributes.
 */
export function sanitizeButtonAttrs(value: unknown): ButtonAttrs {
  const input = isRecord(value) ? value : {};

  return {
    label: text(input.label, ButtonValidation.maxLabelLength),
    color:
      typeof input.color === "string" && colorPattern.test(input.color)
        ? input.color
        : null,
    actions: (Array.isArray(input.actions) ? input.actions : [])
      .slice(0, ButtonValidation.maxActions)
      .map(sanitizeAction)
      .filter((action): action is ButtonAction => !!action),
  };
}

/**
 * Read the attributes of a button block from their JSON form.
 *
 * @param json the JSON text.
 * @returns valid attributes, the defaults if the text is not valid JSON.
 */
export function parseButtonAttrs(json: string | null | undefined): ButtonAttrs {
  try {
    return sanitizeButtonAttrs(JSON.parse(json ?? ""));
  } catch {
    return sanitizeButtonAttrs(undefined);
  }
}

/**
 * Whether a step has everything it needs to run.
 *
 * @param action the step.
 * @returns false for a step that would do nothing, such as a link step
 * without a link.
 */
export function isButtonActionComplete(action: ButtonAction): boolean {
  switch (action.type) {
    case ButtonActionType.InsertTemplate:
      return !!action.templateId;
    case ButtonActionType.CreateDocument:
      return true;
    case ButtonActionType.SetProperties:
      return Object.keys(action.values).length > 0;
    case ButtonActionType.OpenLink:
      return !!action.href;
  }
}

/**
 * Whether a property can be given a value by a button. Calculated properties
 * cannot.
 *
 * @param definition the definition of the property.
 * @returns true if a button can set the property.
 */
export function isSettableProperty(definition: PropertyDefinition): boolean {
  return normalizePropertyValue(definition, null).ok;
}

/**
 * Check the property values of a button step against the properties as they
 * are now. Values of properties that no longer exist are left out.
 *
 * @param definitions the properties of the collection.
 * @param values the stored values by property id.
 * @returns the values to save.
 * @throws {Error} if a value does not fit its property.
 */
export function resolveButtonValues(
  definitions: PropertyDefinition[],
  values: PropertyValues
): PropertyValues {
  const resolved: PropertyValues = {};

  for (const definition of definitions) {
    if (!(definition.id in values)) {
      continue;
    }
    const result = normalizePropertyValue(definition, values[definition.id]);
    if (!result.ok) {
      throw new Error(result.message);
    }
    resolved[definition.id] = result.value;
  }
  return resolved;
}
