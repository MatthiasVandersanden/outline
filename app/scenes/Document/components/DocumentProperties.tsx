import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import { breakpoint } from "@shared/styles/breakpoint";
import type { PropertyDefinition, PropertyValue } from "@shared/types";
import { PropertyType } from "@shared/types";
import { isEditableType, isEmptyValue } from "@shared/utils/properties";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import NudeButton from "~/components/NudeButton";
import {
  PropertyNew,
  PropertySettings,
} from "~/components/Properties/PropertySettings";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import { propertyValueOf } from "~/components/Properties/computed";
import { PropertyTypeIcon } from "~/components/Properties/propertyTypes";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";

interface Props {
  /** The document to show the properties of. */
  document: Document;
  /** Whether the user can change the values. */
  canUpdate: boolean;
}

interface RowProps extends Props {
  /** The collection that defines the property. */
  collection: Collection;
  /** The property. */
  definition: PropertyDefinition;
  /** Whether the user can change the property itself. */
  canManage: boolean;
}

/** One property of a document: its name and its value. */
const PropertyRow = observer(function PropertyRow_({
  document,
  collection,
  definition,
  canUpdate,
  canManage,
}: RowProps) {
  const { t } = useTranslation();
  const { documents } = useStores();

  const handleChange = React.useCallback(
    async (value: PropertyValue) => {
      try {
        await document.setProperty(definition.id, value);
      } catch {
        toast.error(t("The property could not be saved."));
      }
    },
    [document, definition.id, t]
  );

  return (
    <Row>
      {canManage ? (
        <Popover>
          <Tooltip content={t("Edit property")}>
            <PopoverTrigger>
              <NameButton
                aria-label={t("Edit property {{ name }}", definition)}
              >
                <PropertyTypeIcon type={definition.type} />
                <span>{definition.name}</span>
              </NameButton>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent
            aria-label={definition.name}
            width={280}
            side="bottom"
            align="start"
          >
            <PropertySettings collection={collection} definition={definition} />
          </PopoverContent>
        </Popover>
      ) : (
        <Name>
          <PropertyTypeIcon type={definition.type} />
          <span>{definition.name}</span>
        </Name>
      )}
      <Value>
        <PropertyValueEditor
          definition={definition}
          value={propertyValueOf(
            definition,
            document,
            collection.propertyDefinitions,
            documents
          )}
          readOnly={!canUpdate || !isEditableType(definition.type)}
          onChange={handleChange}
          onCreateOption={
            canManage &&
            (definition.type === PropertyType.Select ||
              definition.type === PropertyType.MultiSelect)
              ? (name) => collection.addPropertyOption(definition.id, name)
              : undefined
          }
        />
      </Value>
    </Row>
  );
});

interface AddButtonProps {
  /** The collection that gets the property. */
  collection: Collection;
}

/** A button that opens a popover to add a property to a collection. */
function PropertyAddButton({ collection }: AddButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const handleAdd = React.useCallback(() => setOpen(false), []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger>
        <AddButton>
          <PlusIcon size={18} />
          {t("Add property")}
        </AddButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("Add property")}
        width={260}
        side="bottom"
        align="start"
      >
        <PropertyNew collection={collection} onAdd={handleAdd} />
      </PopoverContent>
    </Popover>
  );
}

/** The order of the properties, for one document. */
interface Order {
  /** The document that the order was made for. */
  documentId: string;
  /** The ids of the properties, the ones with a value first. */
  ids: readonly string[];
}

/**
 * Whether a document has a value for a property that a user filled in.
 *
 * @param document the document.
 * @param definition the property.
 * @returns true if the property has a value worth showing.
 */
function isFilled(document: Document, definition: PropertyDefinition) {
  const value = document.properties[definition.id];
  return (
    isEditableType(definition.type) && !isEmptyValue(value) && value !== false
  );
}

/**
 * The ids of the properties of a document, the ones that a user filled in
 * first.
 *
 * @param document the document.
 * @param definitions the properties of its collection.
 * @returns the ids in the order to show them.
 */
function filledFirst(document: Document, definitions: PropertyDefinition[]) {
  return [
    ...definitions.filter((definition) => isFilled(document, definition)),
    ...definitions.filter((definition) => !isFilled(document, definition)),
  ].map((definition) => definition.id);
}

/**
 * The number of properties that a document has a value for.
 *
 * @param document the document.
 * @param definitions the properties of its collection.
 * @returns the number of properties with a value that a user filled in.
 */
export function filledPropertyCount(
  document: Document,
  definitions: PropertyDefinition[]
) {
  return definitions.filter((definition) => isFilled(document, definition))
    .length;
}

/**
 * The properties of a document, for the details panel. The collection of the
 * document defines which properties there are. The ones that the document has
 * a value for come first. The order is made once per document, so that a row
 * does not move while the user works in it. A user that can update the
 * collection can add, change and delete properties.
 *
 * @param props the document, and whether its values can be changed.
 * @returns the list of properties, or null if the document has no collection.
 */
export const DocumentProperties = observer(function DocumentProperties_({
  document,
  canUpdate,
}: Props) {
  const { t } = useTranslation();
  const { collections } = useStores();
  const collection = document.collectionId
    ? collections.get(document.collectionId)
    : undefined;
  const canManage = usePolicy(collection).update && canUpdate;
  const definitions = collection?.propertyDefinitions ?? emptyDefinitions;
  const [order, setOrder] = React.useState<Order>(() => ({
    documentId: document.id,
    ids: filledFirst(document, definitions),
  }));

  let ids = order.ids;

  if (order.documentId !== document.id) {
    ids = filledFirst(document, definitions);
    setOrder({ documentId: document.id, ids });
  }

  if (!collection) {
    return null;
  }

  // Properties that were added since the order was made go last.
  const position = new Map(ids.map((id, index) => [id, index]));
  const sorted = [...definitions].sort(
    (a, b) =>
      (position.get(a.id) ?? ids.length) - (position.get(b.id) ?? ids.length)
  );

  return (
    <List data-document-properties aria-label={t("Properties")}>
      {sorted.map((definition) => (
        <PropertyRow
          key={definition.id}
          document={document}
          collection={collection}
          definition={definition}
          canUpdate={canUpdate}
          canManage={canManage}
        />
      ))}
      {!sorted.length && !canManage && (
        <Empty>{t("This collection has no properties.")}</Empty>
      )}
      {canManage && <PropertyAddButton collection={collection} />}
    </List>
  );
});

/** Shared, so that a collection without properties does not make new arrays. */
const emptyDefinitions: PropertyDefinition[] = [];

const List = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 14px;
`;

const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;

  ${breakpoint("tablet")`
    grid-template-columns: 120px minmax(0, 1fr);
    gap: 4px;
  `};
`;

const Name = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 6px 0 2px;
  color: ${s("textTertiary")};

  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const NameButton = styled(NudeButton)`
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 28px;
  padding: 0 6px 0 2px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  font-size: 14px;
  line-height: 20px;
  text-align: start;

  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover,
  &[aria-expanded="true"] {
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }
`;

const Value = styled.div`
  min-width: 0;
`;

const AddButton = styled(NudeButton)`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  align-self: flex-start;
  width: auto;
  height: 28px;
  padding: 0 8px 0 2px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  font-size: 14px;
  line-height: 20px;
  opacity: 0.7;

  &:hover,
  &[aria-expanded="true"] {
    opacity: 1;
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }
`;

const Empty = styled.span`
  color: ${s("textTertiary")};
  padding: 4px 2px;
`;
