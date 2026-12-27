import { observer } from "mobx-react";
import { CloseIcon, TrashIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type {
  AutomationAction,
  CreateDocumentAction,
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "@shared/types";
import { AutomationActionType } from "@shared/types";
import { automationDatePlaceholder } from "@shared/utils/automations";
import { AutomationValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import Input from "~/components/Input";
import { InputSelect, type Option } from "~/components/InputSelect";
import NudeButton from "~/components/NudeButton";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";
import { Row, ValueBox } from "./components";

/** The value of a select that stands for no choice. */
const none = "none";

interface Props {
  /** The collection of the automation. */
  collection: Collection;
  /** The document that the dialog was opened from, offered as a parent. */
  document?: Document;
  /** The properties that an action can set. */
  definitions: PropertyDefinition[];
  /** The action that is edited. */
  action: AutomationAction;
  /** Whether the action can set a property of the triggering document. */
  allowSetProperty: boolean;
  /** Called with the changed action. */
  onChange: (action: AutomationAction) => void;
  /** Called to remove the action, if it can be removed. */
  onRemove?: () => void;
}

/**
 * One step of the "Do" part of an automation: the kind of action and its
 * settings.
 *
 * @param props the collection, the action and the change handlers.
 * @returns the form fields of the action.
 */
export const ActionEditor = observer(function ActionEditor_({
  collection,
  document,
  definitions,
  action,
  allowSetProperty,
  onChange,
  onRemove,
}: Props) {
  const { t } = useTranslation();
  const { documents, templates } = useStores();

  const typeOptions: Option[] = useMemo(
    () => [
      ...(allowSetProperty
        ? [
            {
              type: "item" as const,
              value: AutomationActionType.SetProperty,
              label: t("Set a property"),
            },
          ]
        : []),
      {
        type: "item",
        value: AutomationActionType.CreateDocument,
        label: t("Create a document"),
      },
    ],
    [t, allowSetProperty]
  );

  const propertyOptions: Option[] = useMemo(
    () =>
      definitions.map((definition) => ({
        type: "item",
        value: definition.id,
        label: definition.name,
      })),
    [definitions]
  );

  const templateOptions: Option[] = [
    { type: "item", value: none, label: t("No template") },
    ...templates.orderedData
      .filter(
        (template) =>
          !template.collectionId || template.collectionId === collection.id
      )
      .map((template) => ({
        type: "item" as const,
        value: template.id,
        label: template.title || t("Untitled"),
      })),
  ];

  const parentId =
    action.type === AutomationActionType.CreateDocument
      ? action.parentDocumentId
      : undefined;
  const parentOptions: Option[] = [
    { type: "item", value: none, label: t("At the top of the collection") },
    ...(document
      ? [
          {
            type: "item" as const,
            value: document.id,
            label: t("Inside {{ title }}", {
              title: document.displayTitle,
            }),
          },
        ]
      : []),
    ...(parentId && parentId !== document?.id
      ? [
          {
            type: "item" as const,
            value: parentId,
            label: t("Inside {{ title }}", {
              title:
                documents.get(parentId)?.displayTitle ?? t("another document"),
            }),
          },
        ]
      : []),
  ];

  const handleTypeChange = (value: string) => {
    if (value === action.type) {
      return;
    }
    if (value === AutomationActionType.SetProperty) {
      onChange({
        type: AutomationActionType.SetProperty,
        propertyId: definitions[0]?.id ?? "",
        value: null,
      });
      return;
    }
    onChange({
      type: AutomationActionType.CreateDocument,
      title: "",
      ...(document ? { parentDocumentId: document.id } : {}),
    });
  };

  const handleCreateChange = (changes: Partial<CreateDocumentAction>) => {
    if (action.type !== AutomationActionType.CreateDocument) {
      return;
    }
    const next = { ...action, ...changes };

    // Keys without a value are left out, as the server stores them.
    onChange({
      type: next.type,
      title: next.title,
      ...(next.templateId ? { templateId: next.templateId } : {}),
      ...(next.parentDocumentId
        ? { parentDocumentId: next.parentDocumentId }
        : {}),
      ...(next.properties && Object.keys(next.properties).length
        ? { properties: next.properties }
        : {}),
    });
  };

  const handlePropertyValue = (
    id: string,
    value: PropertyValue | undefined
  ) => {
    if (action.type !== AutomationActionType.CreateDocument) {
      return;
    }
    const properties: PropertyValues = { ...action.properties };
    if (value === undefined) {
      delete properties[id];
    } else {
      properties[id] = value;
    }
    handleCreateChange({ properties });
  };

  const renderSetProperty = () => {
    if (action.type !== AutomationActionType.SetProperty) {
      return null;
    }
    const definition = definitions.find((d) => d.id === action.propertyId);

    if (!definitions.length) {
      return (
        <Text as="p" type="secondary" size="small">
          {t("This collection has no properties yet.")}
        </Text>
      );
    }
    return (
      <Row>
        <InputSelect
          options={propertyOptions}
          value={action.propertyId}
          onChange={(propertyId) =>
            onChange({ type: action.type, propertyId, value: null })
          }
          label={t("Property")}
          labelHidden
        />
        {definition && (
          <ValueBox>
            <PropertyValueEditor
              definition={definition}
              value={action.value}
              onChange={(value) => onChange({ ...action, value })}
              placeholder={t("Empty")}
            />
          </ValueBox>
        )}
      </Row>
    );
  };

  const renderCreateDocument = () => {
    if (action.type !== AutomationActionType.CreateDocument) {
      return null;
    }
    const values = action.properties ?? {};
    const unused = propertyOptions.filter(
      (option) => option.type === "item" && !(option.value in values)
    );

    return (
      <>
        <Input
          label={t("Title")}
          labelHidden
          placeholder={t("Title of the document")}
          value={action.title}
          maxLength={AutomationValidation.maxTitleLength}
          onChange={(event) =>
            handleCreateChange({ title: event.currentTarget.value })
          }
          margin={0}
        />
        <Text as="p" type="tertiary" size="small">
          {t(
            "{{ placeholder }} in the title becomes the date of the run. Without a title, the title of the template is used.",
            { placeholder: automationDatePlaceholder }
          )}
        </Text>
        <Row>
          <InputSelect
            options={templateOptions}
            value={action.templateId ?? none}
            onChange={(value) =>
              handleCreateChange({
                templateId: value === none ? undefined : value,
              })
            }
            label={t("Template")}
            labelHidden
          />
          <InputSelect
            options={parentOptions}
            value={action.parentDocumentId ?? none}
            onChange={(value) =>
              handleCreateChange({
                parentDocumentId: value === none ? undefined : value,
              })
            }
            label={t("Location")}
            labelHidden
          />
        </Row>
        {definitions
          .filter((definition) => definition.id in values)
          .map((definition) => (
            <PropertyRow key={definition.id}>
              <PropertyName>{definition.name}</PropertyName>
              <ValueBox>
                <PropertyValueEditor
                  definition={definition}
                  value={values[definition.id]}
                  onChange={(value) =>
                    handlePropertyValue(definition.id, value)
                  }
                  placeholder={t("Empty")}
                />
              </ValueBox>
              <Tooltip content={t("Remove property")}>
                <NudeButton
                  aria-label={t("Remove property")}
                  onClick={() => handlePropertyValue(definition.id, undefined)}
                >
                  <CloseIcon size={18} />
                </NudeButton>
              </Tooltip>
            </PropertyRow>
          ))}
        {unused.length > 0 && (
          <InputSelect
            options={unused}
            value={null}
            onChange={(id) => handlePropertyValue(id, null)}
            label={t("Property of the new document")}
            displayValue={() => t("Set a property of the new document")}
            labelHidden
          />
        )}
      </>
    );
  };

  return (
    <Step>
      <Row>
        <InputSelect
          options={typeOptions}
          value={action.type}
          onChange={handleTypeChange}
          label={t("Action")}
          labelHidden
        />
        {onRemove && (
          <Tooltip content={t("Remove action")}>
            <RemoveButton aria-label={t("Remove action")} onClick={onRemove}>
              <TrashIcon size={18} />
            </RemoveButton>
          </Tooltip>
        )}
      </Row>
      {renderSetProperty()}
      {renderCreateDocument()}
    </Step>
  );
});

const Step = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;

  & + & {
    padding-top: 12px;
    border-top: 1px solid ${s("divider")};
  }
`;

const RemoveButton = styled(NudeButton)`
  && {
    flex: 0 0 24px;
    color: ${s("textTertiary")};
  }
`;

const PropertyRow = styled.div`
  display: grid;
  grid-template-columns: minmax(80px, 140px) 1fr 24px;
  align-items: center;
  gap: 8px;
`;

const PropertyName = styled.span`
  overflow: hidden;
  color: ${s("textSecondary")};
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
