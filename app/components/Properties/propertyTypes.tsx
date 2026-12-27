import {
  BulletedListIcon,
  CalendarIcon,
  CaretDownIcon,
  CaseSensitiveIcon,
  CheckboxIcon,
  ClockIcon,
  GlobeIcon,
  GoToIcon,
  HashtagIcon,
  LinkIcon,
  MathIcon,
  UserIcon,
} from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { PropertyType, RollupAggregate } from "@shared/types";
import { computeRollup } from "@shared/utils/properties";
import type DocumentsStore from "~/stores/DocumentsStore";

/**
 * The names of the property types, in the order they are offered.
 *
 * @returns the translated name of each property type.
 */
export function usePropertyTypeNames(): Record<PropertyType, string> {
  const { t } = useTranslation();

  return useMemo(
    () => ({
      [PropertyType.Text]: t("Text"),
      [PropertyType.Number]: t("Number"),
      [PropertyType.Select]: t("Select"),
      [PropertyType.MultiSelect]: t("Multi-select"),
      [PropertyType.Date]: t("Date"),
      [PropertyType.Checkbox]: t("Checkbox"),
      [PropertyType.Url]: t("Link"),
      [PropertyType.User]: t("Person"),
      [PropertyType.Relation]: t("Relation"),
      [PropertyType.Rollup]: t("Rollup"),
      [PropertyType.Formula]: t("Formula"),
      [PropertyType.UniqueId]: t("ID"),
      [PropertyType.Location]: t("Place"),
      [PropertyType.CreatedBy]: t("Created by"),
      [PropertyType.UpdatedBy]: t("Last edited by"),
      [PropertyType.CreatedAt]: t("Created time"),
      [PropertyType.UpdatedAt]: t("Last edited time"),
    }),
    [t]
  );
}

/**
 * The names of the ways that a rollup combines values.
 *
 * @returns the translated name of each aggregate.
 */
export function useRollupAggregateNames(): Record<RollupAggregate, string> {
  const { t } = useTranslation();

  return useMemo(
    () => ({
      [RollupAggregate.Count]: t("Count documents"),
      [RollupAggregate.CountValues]: t("Count values"),
      [RollupAggregate.Sum]: t("Sum"),
      [RollupAggregate.Average]: t("Average"),
      [RollupAggregate.Min]: t("Minimum"),
      [RollupAggregate.Max]: t("Maximum"),
      [RollupAggregate.List]: t("Show values"),
    }),
    [t]
  );
}

interface IconProps {
  /** The type of the property. */
  type: PropertyType;
  /** The size of the icon in pixels. */
  size?: number;
}

/**
 * The icon of a property type.
 *
 * @param props the type and size.
 * @returns the icon.
 */
export function PropertyTypeIcon({ type, size = 18 }: IconProps) {
  switch (type) {
    case PropertyType.Number:
      return <HashtagIcon size={size} />;
    case PropertyType.Select:
      return <CaretDownIcon size={size} />;
    case PropertyType.MultiSelect:
      return <BulletedListIcon size={size} />;
    case PropertyType.Date:
      return <CalendarIcon size={size} />;
    case PropertyType.Checkbox:
      return <CheckboxIcon size={size} checked />;
    case PropertyType.Url:
      return <LinkIcon size={size} />;
    case PropertyType.User:
      return <UserIcon size={size} />;
    case PropertyType.Relation:
      return <GoToIcon size={size} />;
    case PropertyType.Rollup:
    case PropertyType.Formula:
      return <MathIcon size={size} />;
    case PropertyType.UniqueId:
      return <HashtagIcon size={size} />;
    case PropertyType.Location:
      return <GlobeIcon size={size} />;
    case PropertyType.CreatedBy:
    case PropertyType.UpdatedBy:
      return <UserIcon size={size} />;
    case PropertyType.CreatedAt:
    case PropertyType.UpdatedAt:
      return <ClockIcon size={size} />;
    default:
      return <CaseSensitiveIcon size={size} />;
  }
}

/**
 * Calculate the value of a rollup property for a document, from the related
 * documents that are loaded. Read it in an observer to follow their changes.
 *
 * @param definition the definition of the property.
 * @param properties the property values of the document.
 * @param documents the documents store.
 * @returns the value, or undefined if the property is not a rollup.
 */
export function rollupValueFor(
  definition: PropertyDefinition,
  properties: PropertyValues,
  documents: DocumentsStore
): number | string | null | undefined {
  if (definition.type !== PropertyType.Rollup || !definition.rollup) {
    return undefined;
  }

  const ids = properties[definition.rollup.relationId];
  const related = (Array.isArray(ids) ? ids : [])
    .map((id) => documents.get(id))
    .filter((document) => !!document)
    .map((document) => document?.properties ?? {});

  return computeRollup(definition.rollup, related);
}
