import type {
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import { isComputedType, titlePropertyId } from "@shared/utils/properties";
import type { FormulaValue } from "@shared/utils/propertyFormula";
import { evaluatePropertyFormula } from "@shared/utils/propertyFormula";
import type Document from "~/models/Document";
import type DocumentsStore from "~/stores/DocumentsStore";
import { rollupValueFor } from "./propertyTypes";

/**
 * The calculated values of one document that are known so far. A formula that
 * is still being calculated has no entry yet, which is how a formula that
 * refers to itself through others is found.
 */
interface Pass {
  /** The values by property id. */
  values: Map<string, PropertyValue>;
  /** The ids of the formulas that are being calculated. */
  visiting: Set<string>;
}

const newPass = (): Pass => ({ values: new Map(), visiting: new Set() });

// The value of a property as a formula reads it: options by their name.
function formulaOperand(
  definition: PropertyDefinition,
  value: PropertyValue | undefined
): FormulaValue {
  const optionName = (id: string) =>
    definition.options?.find((option) => option.id === id)?.name ?? "";

  if (value === undefined || value === null) {
    return null;
  }
  if (Array.isArray(value)) {
    return definition.type === PropertyType.MultiSelect
      ? value.map(optionName).join(", ")
      : value.length;
  }
  if (definition.type === PropertyType.Select && typeof value === "string") {
    return optionName(value);
  }
  return value;
}

function compute(
  definition: PropertyDefinition,
  document: Document,
  definitions: PropertyDefinition[],
  documents: DocumentsStore,
  pass: Pass
): PropertyValue {
  switch (definition.type) {
    case PropertyType.Rollup:
      return rollupValueFor(definition, document.properties, documents) ?? null;
    case PropertyType.CreatedBy:
      return document.createdBy?.id ?? null;
    case PropertyType.UpdatedBy:
      return document.updatedBy?.id ?? null;
    case PropertyType.CreatedAt:
      return document.createdAt;
    case PropertyType.UpdatedAt:
      return document.updatedAt;
    case PropertyType.Formula:
      return computeFormula(definition, document, definitions, documents, pass);
    default:
      return document.properties[definition.id] ?? null;
  }
}

// Every formula is calculated once per pass, however often others refer to
// it, so that the work stays linear in the number of formulas.
function computeFormula(
  definition: PropertyDefinition,
  document: Document,
  definitions: PropertyDefinition[],
  documents: DocumentsStore,
  pass: Pass
): PropertyValue {
  const known = pass.values.get(definition.id);
  if (known !== undefined) {
    return known;
  }

  // A formula that refers to itself, directly or through others, is empty.
  if (pass.visiting.has(definition.id)) {
    return null;
  }
  pass.visiting.add(definition.id);

  const result = evaluatePropertyFormula(definition.formula ?? "", (name) => {
    const key = name.trim().toLowerCase();
    if (key === titlePropertyId) {
      return document.title;
    }
    const target = definitions.find(
      (item) => item.name.toLowerCase() === key && item.id !== definition.id
    );
    if (!target) {
      return undefined;
    }
    return formulaOperand(
      target,
      isComputedType(target.type)
        ? compute(target, document, definitions, documents, pass)
        : document.properties[target.id]
    );
  });
  const value = result.ok ? result.value : null;
  pass.visiting.delete(definition.id);
  pass.values.set(definition.id, value);
  return value;
}

/**
 * The value of a property of a document: the stored value, or the calculated
 * value of a rollup, a formula, or a created or updated property. Read it in
 * an observer to follow the documents that the value depends on.
 *
 * @param definition the definition of the property.
 * @param document the document.
 * @param definitions all property definitions of the collection, which a
 * formula may refer to by name.
 * @param documents the documents store, which a rollup reads from.
 * @returns the value, null if there is none.
 */
export function propertyValueOf(
  definition: PropertyDefinition,
  document: Document,
  definitions: PropertyDefinition[],
  documents: DocumentsStore
): PropertyValue {
  return compute(definition, document, definitions, documents, newPass());
}

/**
 * The values of all properties of a document, calculated ones included.
 *
 * @param document the document.
 * @param definitions the property definitions of the collection.
 * @param documents the documents store.
 * @returns the values by property id.
 */
export function propertyValuesOf(
  document: Document,
  definitions: PropertyDefinition[],
  documents: DocumentsStore
): PropertyValues {
  const values: PropertyValues = { ...document.properties };
  const pass = newPass();
  for (const definition of definitions) {
    if (isComputedType(definition.type)) {
      values[definition.id] = compute(
        definition,
        document,
        definitions,
        documents,
        pass
      );
    }
  }
  return values;
}
