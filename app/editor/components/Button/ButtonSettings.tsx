import { CaretDownIcon, CaretUpIcon, CloseIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { colorPalette } from "@shared/constants";
import { s } from "@shared/styles";
import type {
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import type {
  ButtonAction,
  ButtonAttrs,
  CreateDocumentAction,
} from "@shared/utils/button";
import {
  ButtonActionType,
  ButtonParent,
  ButtonValidation,
  createButtonAction,
  isSettableProperty,
} from "@shared/utils/button";
import { isUrlValue } from "@shared/utils/properties";
import { DocumentValidation, PropertyValidation } from "@shared/validations";
import NudeButton from "~/components/NudeButton";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";

/** A template that a step of a button can use. */
export interface TemplateChoice {
  /** The id of the template. */
  id: string;
  /** The title of the template. */
  title: string;
}

interface Props {
  /** The attributes of the button. */
  attrs: ButtonAttrs;
  /** The properties of the collection of the document. */
  definitions: PropertyDefinition[];
  /** The templates that the user can choose from. */
  templates: TemplateChoice[];
  /** Called with the changed attributes. */
  onChange: (attrs: ButtonAttrs) => void;
}

/**
 * The names of the steps that a button can have.
 *
 * @returns the translated name of each kind of step.
 */
export function useButtonActionNames(): Record<ButtonActionType, string> {
  const { t } = useTranslation();

  return React.useMemo(
    () => ({
      [ButtonActionType.InsertTemplate]: t("Insert a template"),
      [ButtonActionType.CreateDocument]: t("Create a document"),
      [ButtonActionType.SetProperties]: t("Set properties"),
      [ButtonActionType.OpenLink]: t("Open a link"),
    }),
    [t]
  );
}

/**
 * Edits a button block: its label, its color and the steps that run when it
 * is clicked.
 *
 * @param props the attributes, what to choose from and the change handler.
 * @returns the settings of the button.
 */
export function ButtonSettings({
  attrs,
  definitions,
  templates,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const names = useButtonActionNames();
  const { actions } = attrs;

  const setActions = (next: ButtonAction[]) =>
    onChange({ ...attrs, actions: next });

  const replace = (index: number, action: ButtonAction) =>
    setActions(actions.map((item, i) => (i === index ? action : item)));

  const move = (index: number, offset: number) => {
    const next = [...actions];
    const [moved] = next.splice(index, 1);
    next.splice(index + offset, 0, moved);
    setActions(next);
  };

  const handleAdd = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const type = Object.values(ButtonActionType).find(
      (item) => item === event.currentTarget.value
    );
    if (type) {
      setActions([...actions, createButtonAction(type)]);
    }
  };

  return (
    <Panel>
      <Field>
        <Label htmlFor="button-label">{t("Label")}</Label>
        <LabelInput
          key={attrs.label}
          id="button-label"
          defaultValue={attrs.label}
          placeholder={t("Button")}
          maxLength={ButtonValidation.maxLabelLength}
          onCommit={(label) => onChange({ ...attrs, label })}
        />
      </Field>

      <Field>
        <Label as="span">{t("Color")}</Label>
        <Swatches role="radiogroup" aria-label={t("Color")}>
          <Swatch
            role="radio"
            aria-checked={attrs.color === null}
            aria-label={t("Default")}
            $color={null}
            onClick={() => onChange({ ...attrs, color: null })}
          />
          {colorPalette.map((color) => (
            <Swatch
              key={color}
              role="radio"
              aria-checked={attrs.color === color}
              aria-label={color}
              $color={color}
              onClick={() => onChange({ ...attrs, color })}
            />
          ))}
        </Swatches>
      </Field>

      <Field>
        <Label as="span">{t("Steps")}</Label>
        {actions.length === 0 && (
          <Text type="secondary" size="small">
            {t("Add a step to choose what the button does.")}
          </Text>
        )}
        {actions.map((action, index) => (
          <Step key={index}>
            <StepHeader>
              <StepName>
                {index + 1}. {names[action.type]}
              </StepName>
              <Tooltip content={t("Move step up")}>
                <IconButton
                  aria-label={t("Move step up")}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <CaretUpIcon size={16} />
                </IconButton>
              </Tooltip>
              <Tooltip content={t("Move step down")}>
                <IconButton
                  aria-label={t("Move step down")}
                  disabled={index === actions.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <CaretDownIcon size={16} />
                </IconButton>
              </Tooltip>
              <Tooltip content={t("Remove step")}>
                <IconButton
                  aria-label={t("Remove step")}
                  onClick={() =>
                    setActions(actions.filter((_, i) => i !== index))
                  }
                >
                  <CloseIcon size={16} />
                </IconButton>
              </Tooltip>
            </StepHeader>
            <ActionEditor
              action={action}
              definitions={definitions}
              templates={templates}
              onChange={(next) => replace(index, next)}
            />
          </Step>
        ))}
        {actions.length < ButtonValidation.maxActions && (
          <Select value="" aria-label={t("Add a step")} onChange={handleAdd}>
            <option value="" disabled>
              {t("Add a step…")}
            </option>
            {Object.values(ButtonActionType).map((type) => (
              <option key={type} value={type}>
                {names[type]}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Panel>
  );
}

interface ActionEditorProps {
  /** The step to edit. */
  action: ButtonAction;
  /** The properties of the collection of the document. */
  definitions: PropertyDefinition[];
  /** The templates that the user can choose from. */
  templates: TemplateChoice[];
  /** Called with the changed step. */
  onChange: (action: ButtonAction) => void;
}

function ActionEditor({
  action,
  definitions,
  templates,
  onChange,
}: ActionEditorProps) {
  const { t } = useTranslation();

  switch (action.type) {
    case ButtonActionType.InsertTemplate:
      return (
        <TemplateSelect
          value={action.templateId}
          templates={templates}
          emptyLabel={t("Choose a template…")}
          onChange={(templateId) => onChange({ ...action, templateId })}
        />
      );

    case ButtonActionType.CreateDocument:
      return (
        <CreateDocumentEditor
          action={action}
          definitions={definitions}
          templates={templates}
          onChange={onChange}
        />
      );

    case ButtonActionType.SetProperties:
      return (
        <ValuesEditor
          values={action.values}
          definitions={definitions}
          emptyText={t("Empty, clears the property")}
          onChange={(values) => onChange({ ...action, values })}
        />
      );

    case ButtonActionType.OpenLink:
      return (
        <LabelInput
          key={action.href}
          type="url"
          aria-label={t("Link")}
          defaultValue={action.href}
          placeholder="https://"
          maxLength={PropertyValidation.maxTextLength}
          validate={isUrlValue}
          onCommit={(href) => onChange({ ...action, href })}
        />
      );
  }
}

interface CreateDocumentEditorProps extends Omit<ActionEditorProps, "action"> {
  /** The step to edit. */
  action: CreateDocumentAction;
}

function CreateDocumentEditor({
  action,
  definitions,
  templates,
  onChange,
}: CreateDocumentEditorProps) {
  const { t } = useTranslation();

  return (
    <>
      <LabelInput
        key={action.title}
        aria-label={t("Title")}
        defaultValue={action.title}
        placeholder={t("Title of the new document")}
        maxLength={DocumentValidation.maxTitleLength}
        onCommit={(title) => onChange({ ...action, title })}
      />
      <TemplateSelect
        value={action.templateId}
        templates={templates}
        emptyLabel={t("No template")}
        allowEmpty
        onChange={(templateId) => onChange({ ...action, templateId })}
      />
      <Select
        aria-label={t("Location")}
        value={action.parent}
        onChange={(event) =>
          onChange({
            ...action,
            parent:
              event.currentTarget.value === ButtonParent.Collection
                ? ButtonParent.Collection
                : ButtonParent.Current,
          })
        }
      >
        <option value={ButtonParent.Current}>
          {t("Nested in this document")}
        </option>
        <option value={ButtonParent.Collection}>
          {t("At the top of the collection")}
        </option>
      </Select>
      <ValuesEditor
        values={action.properties}
        definitions={definitions}
        emptyText={t("Empty")}
        onChange={(properties) => onChange({ ...action, properties })}
      />
      <CheckRow>
        <input
          type="checkbox"
          checked={action.open}
          onChange={(event) =>
            onChange({ ...action, open: event.currentTarget.checked })
          }
        />
        {t("Open the document after it is created")}
      </CheckRow>
    </>
  );
}

interface TemplateSelectProps {
  /** The id of the chosen template, if any. */
  value: string | null;
  /** The templates to choose from. */
  templates: TemplateChoice[];
  /** The text of the choice that stands for no template. */
  emptyLabel: string;
  /** Whether no template is a valid choice. */
  allowEmpty?: boolean;
  /** Called with the id of the chosen template. */
  onChange: (templateId: string | null) => void;
}

function TemplateSelect({
  value,
  templates,
  emptyLabel,
  allowEmpty = false,
  onChange,
}: TemplateSelectProps) {
  const { t } = useTranslation();
  const isKnown = !value || templates.some((item) => item.id === value);

  return (
    <Select
      aria-label={t("Template")}
      value={value ?? ""}
      onChange={(event) => onChange(event.currentTarget.value || null)}
    >
      <option value="" disabled={!allowEmpty}>
        {emptyLabel}
      </option>
      {!isKnown && value && (
        <option value={value}>{t("A template that is not available")}</option>
      )}
      {templates.map((template) => (
        <option key={template.id} value={template.id}>
          {template.title}
        </option>
      ))}
    </Select>
  );
}

interface ValuesEditorProps {
  /** The values by property id. */
  values: PropertyValues;
  /** The properties of the collection of the document. */
  definitions: PropertyDefinition[];
  /** The text shown for a property without a value. */
  emptyText: string;
  /** Called with the changed values. */
  onChange: (values: PropertyValues) => void;
}

/** The value that a property gets when it is added to a step. */
const initialValue = (definition: PropertyDefinition): PropertyValue =>
  definition.type === PropertyType.Checkbox ? true : null;

function ValuesEditor({
  values,
  definitions,
  emptyText,
  onChange,
}: ValuesEditorProps) {
  const { t } = useTranslation();
  const settable = definitions.filter(isSettableProperty);
  const chosen = settable.filter((definition) => definition.id in values);
  const available = settable.filter((definition) => !(definition.id in values));

  const handleAdd = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const definition = available.find(
      (item) => item.id === event.currentTarget.value
    );
    if (definition) {
      onChange({ ...values, [definition.id]: initialValue(definition) });
    }
  };

  const handleRemove = (id: string) =>
    onChange(
      Object.fromEntries(Object.entries(values).filter(([key]) => key !== id))
    );

  if (settable.length === 0) {
    return (
      <Text type="secondary" size="small">
        {t("This collection has no properties to set yet.")}
      </Text>
    );
  }

  return (
    <>
      {chosen.map((definition) => (
        <ValueRow key={definition.id}>
          <ValueName title={definition.name}>{definition.name}</ValueName>
          <ValueCell>
            <PropertyValueEditor
              definition={definition}
              value={values[definition.id]}
              placeholder={emptyText}
              onChange={(value) =>
                onChange({ ...values, [definition.id]: value })
              }
            />
          </ValueCell>
          <Tooltip content={t("Remove property")}>
            <IconButton
              aria-label={t("Remove {{ name }}", { name: definition.name })}
              onClick={() => handleRemove(definition.id)}
            >
              <CloseIcon size={16} />
            </IconButton>
          </Tooltip>
        </ValueRow>
      ))}
      {available.length > 0 && (
        <Select value="" aria-label={t("Add a property")} onChange={handleAdd}>
          <option value="" disabled>
            {t("Add a property…")}
          </option>
          {available.map((definition) => (
            <option key={definition.id} value={definition.id}>
              {definition.name}
            </option>
          ))}
        </Select>
      )}
    </>
  );
}

interface LabelInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value"
> {
  /** Called with the trimmed text when the user leaves the field. */
  onCommit: (value: string) => void;
  /** Whether a text that is not empty can be stored. */
  validate?: (value: string) => boolean;
}

/**
 * A text field that keeps what is typed until the user leaves it or presses
 * Enter, so that the document does not change on every key.
 */
function LabelInput({ onCommit, validate, ...rest }: LabelInputProps) {
  const [isInvalid, setInvalid] = React.useState(false);

  const commit = (input: HTMLInputElement) => {
    const value = input.value.trim();
    if (value && validate && !validate(value)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (value !== rest.defaultValue) {
      onCommit(value);
    }
  };

  return (
    <Input
      type="text"
      {...rest}
      aria-invalid={isInvalid}
      onBlur={(event) => commit(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit(event.currentTarget);
        }
      }}
    />
  );
}

const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Label = styled.label`
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

const Input = styled.input`
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  outline: none;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 14px;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }

  &[aria-invalid="true"] {
    border-color: ${s("danger")};
  }
`;

const Select = styled.select`
  min-width: 0;
  height: 30px;
  padding: 0 4px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  outline: none;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 14px;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }
`;

const Swatches = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const Swatch = styled.button<{ $color: string | null }>`
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: ${(props) => props.$color ?? props.theme.accent};
  cursor: var(--pointer);

  &[aria-checked="true"] {
    box-shadow:
      0 0 0 2px ${s("menuBackground")},
      0 0 0 4px ${s("textSecondary")};
  }
`;

const Step = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid ${s("divider")};
  border-radius: 6px;
`;

const StepHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

const StepName = styled.span`
  flex: 1 1 auto;
  color: ${s("text")};
  font-size: 14px;
  font-weight: 500;
`;

const IconButton = styled(NudeButton)`
  flex-shrink: 0;
  color: ${s("textTertiary")};

  &:hover:not(:disabled) {
    color: ${s("text")};
  }

  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;

const ValueRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
`;

const ValueName = styled.span`
  flex: 0 0 96px;
  overflow: hidden;
  color: ${s("textSecondary")};
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const ValueCell = styled.div`
  flex: 1 1 0;
  min-width: 0;
`;

const CheckRow = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  color: ${s("textSecondary")};
  font-size: 14px;
  cursor: var(--pointer);
`;
