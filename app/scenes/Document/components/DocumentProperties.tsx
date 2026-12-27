import { observer } from "mobx-react";
import { CollapsedIcon, PlusIcon } from "outline-icons";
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
import { SlideDown } from "~/components/SlideDown";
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

/**
 * The properties of a document, shown beneath its title. The collection of
 * the document defines which properties there are. The properties that the
 * document has a value for show; the empty ones and the ones that are filled
 * in automatically are behind a toggle. A user that can update the collection
 * can add, change and delete properties.
 *
 * @param props the document, and whether its values can be changed.
 * @returns the list of properties, or null if there is nothing to show.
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
  const [isAdding, setAdding] = React.useState(false);
  const [showsAll, setShowsAll] = React.useState(false);
  const definitions = collection?.propertyDefinitions ?? [];

  // Without properties, `DocumentPropertyAdd` offers to add the first one.
  if (!collection || !definitions.length) {
    return null;
  }

  const isFilled = (definition: PropertyDefinition) => {
    const value = document.properties[definition.id];
    return (
      isEditableType(definition.type) && !isEmptyValue(value) && value !== false
    );
  };
  const filled = definitions.filter(isFilled);
  const rest = definitions.filter((definition) => !isFilled(definition));

  const rows = (items: PropertyDefinition[]) =>
    items.map((definition) => (
      <PropertyRow
        key={definition.id}
        document={document}
        collection={collection}
        definition={definition}
        canUpdate={canUpdate}
        canManage={canManage}
      />
    ));

  return (
    <List data-document-properties aria-label={t("Properties")}>
      {rows(filled)}
      <SlideDown open={showsAll}>
        <More>
          {rows(rest)}
          {canManage && (
            <Popover open={isAdding} onOpenChange={setAdding}>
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
                <PropertyNew
                  collection={collection}
                  onAdd={() => setAdding(false)}
                />
              </PopoverContent>
            </Popover>
          )}
        </More>
      </SlideDown>
      {(rest.length > 0 || canManage) && (
        <MoreButton
          aria-expanded={showsAll}
          onClick={() => setShowsAll(!showsAll)}
        >
          <CollapsedIcon size={18} />
          {showsAll
            ? t("Show fewer properties")
            : rest.length > 0
              ? `${t("More properties")} · ${rest.length}`
              : t("Add property")}
        </MoreButton>
      )}
    </List>
  );
});

interface AddProps {
  /** The document whose collection gets the property. */
  document: Document;
}

/**
 * A button to add the first property to the collection of a document. It
 * shows for users that can update the collection, while it has no properties.
 *
 * @param props the document.
 * @returns the button, or null.
 */
export const DocumentPropertyAdd = observer(function DocumentPropertyAdd_({
  document,
}: AddProps) {
  const { t } = useTranslation();
  const { collections } = useStores();
  const collection = document.collectionId
    ? collections.get(document.collectionId)
    : undefined;
  const can = usePolicy(collection);
  const [open, setOpen] = React.useState(false);

  if (
    !collection ||
    !can.update ||
    collection.propertyDefinitions.length ||
    !document.isActive ||
    document.isLocked
  ) {
    return null;
  }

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
        <PropertyNew collection={collection} onAdd={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
});

const List = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: -0.4em 0 1.4em;
  font-size: 14px;

  @media print {
    button {
      display: none;
    }
  }
`;

const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;

  ${breakpoint("tablet")`
    grid-template-columns: 160px minmax(0, 1fr);
    gap: 8px;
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

const More = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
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

const MoreButton = styled(AddButton)`
  svg {
    transform: rotate(-90deg);
    transition: transform 150ms ease-out;
  }

  &[aria-expanded="true"] {
    opacity: 0.7;
    background: none;

    svg {
      transform: rotate(-180deg);
    }
  }

  &[aria-expanded="true"]:hover {
    opacity: 1;
    background: ${s("backgroundSecondary")};
  }
`;
