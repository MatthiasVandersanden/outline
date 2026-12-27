import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { v4 as uuidv4 } from "uuid";
import type {
  AutomationAction,
  AutomationTrigger,
  PropertyDefinition,
} from "@shared/types";
import { AutomationActionType, AutomationTriggerType } from "@shared/types";
import { isActionAllowed } from "@shared/utils/automations";
import { toError } from "@shared/utils/error";
import { isEditableType } from "@shared/utils/properties";
import { AutomationValidation } from "@shared/validations";
import type Automation from "~/models/Automation";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import useStores from "~/hooks/useStores";
import { ActionEditor } from "./ActionEditor";
import { TriggerEditor } from "./TriggerEditor";
import { Section, SectionLabel } from "./components";

interface Props {
  /** The collection of the automation. */
  collection: Collection;
  /** The document that the dialog was opened from, offered as a parent. */
  document?: Document;
  /** The automation to change, a new one is created without it. */
  automation?: Automation;
  /** Called when the form is done, saved or not. */
  onClose: () => void;
}

/** An action in the form, with an id that stays the same while it is edited. */
interface Step {
  id: string;
  action: AutomationAction;
}

function toStep(action: AutomationAction): Step {
  return { id: uuidv4(), action };
}

function defaultAction(
  trigger: AutomationTrigger,
  definitions: PropertyDefinition[],
  document?: Document
): AutomationAction {
  if (trigger.type !== AutomationTriggerType.Schedule && definitions.length) {
    return {
      type: AutomationActionType.SetProperty,
      propertyId: definitions[0].id,
      value: null,
    };
  }
  return {
    type: AutomationActionType.CreateDocument,
    title: "",
    ...(document ? { parentDocumentId: document.id } : {}),
  };
}

function defaultTrigger(definitions: PropertyDefinition[]): AutomationTrigger {
  return definitions.length
    ? {
        type: AutomationTriggerType.PropertyChanged,
        propertyId: definitions[0].id,
      }
    : { type: AutomationTriggerType.DocumentCreated };
}

/**
 * The form of one automation, in two parts: "When" holds the trigger and "Do"
 * holds the actions.
 *
 * @param props the collection, the automation to change and the close
 * handler.
 * @returns the form.
 */
export const AutomationEditor = observer(function AutomationEditor_({
  collection,
  document,
  automation,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const { automations, templates } = useStores();
  const definitions = useMemo(
    () =>
      collection.propertyDefinitions.filter((definition) =>
        isEditableType(definition.type)
      ),
    [collection.propertyDefinitions]
  );

  const [name, setName] = useState(() => automation?.name ?? "");
  const [trigger, setTrigger] = useState<AutomationTrigger>(
    () => automation?.trigger ?? defaultTrigger(definitions)
  );
  const [steps, setSteps] = useState<Step[]>(() =>
    (
      automation?.actions ?? [
        defaultAction(defaultTrigger(definitions), definitions, document),
      ]
    ).map(toStep)
  );
  const [isSaving, setSaving] = useState(false);

  useEffect(() => {
    void templates.fetchAll();
  }, [templates]);

  const handleTriggerChange = useCallback(
    (next: AutomationTrigger) => {
      setTrigger(next);

      // Actions that the new trigger cannot have are dropped.
      setSteps((current) => {
        const allowed = current.filter((step) =>
          isActionAllowed(next, step.action)
        );
        return allowed.length
          ? allowed
          : [toStep(defaultAction(next, definitions, document))];
      });
    },
    [definitions, document]
  );

  const handleActionChange = (id: string, action: AutomationAction) => {
    setSteps((current) =>
      current.map((step) => (step.id === id ? { id, action } : step))
    );
  };

  const handleActionRemove = (id: string) => {
    setSteps((current) => current.filter((step) => step.id !== id));
  };

  const handleActionAdd = () => {
    setSteps((current) => [
      ...current,
      toStep(defaultAction(trigger, definitions, document)),
    ]);
  };

  const validate = (): string | undefined => {
    const ids = new Set(definitions.map((definition) => definition.id));

    if (!name.trim()) {
      return t("Give the automation a name.");
    }
    if (trigger.type === AutomationTriggerType.PropertyChanged) {
      if (!ids.has(trigger.propertyId)) {
        return t("Choose the property that the automation watches.");
      }
      if (trigger.to === "") {
        return t("Choose the value that the property must change to.");
      }
    }
    for (const { action } of steps) {
      if (
        action.type === AutomationActionType.SetProperty &&
        !ids.has(action.propertyId)
      ) {
        return t("Choose the property that the automation sets.");
      }
      if (
        action.type === AutomationActionType.CreateDocument &&
        !action.title.trim() &&
        !action.templateId
      ) {
        return t("A new document needs a title or a template.");
      }
    }
    return undefined;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      toast.error(problem);
      return;
    }

    setSaving(true);
    try {
      const fields = {
        name: name.trim(),
        trigger,
        actions: steps.map((step) => step.action),
      };
      if (automation) {
        await automations.update({ id: automation.id, ...fields });
      } else {
        await automations.create({ collectionId: collection.id, ...fields });
      }
      onClose();
    } catch (err) {
      toast.error(toError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const allowSetProperty = trigger.type !== AutomationTriggerType.Schedule;

  return (
    <Form onSubmit={handleSubmit}>
      <Input
        label={t("Name")}
        placeholder={t("Name of the automation")}
        value={name}
        maxLength={AutomationValidation.maxNameLength}
        onChange={(event) => setName(event.currentTarget.value)}
        autoFocus={!automation}
        required
        margin={0}
      />
      <Section aria-label={t("When")}>
        <SectionLabel>{t("When")}</SectionLabel>
        <TriggerEditor
          definitions={definitions}
          trigger={trigger}
          onChange={handleTriggerChange}
        />
      </Section>
      <Section aria-label={t("Do")}>
        <SectionLabel>{t("Do")}</SectionLabel>
        {steps.map((step) => (
          <ActionEditor
            key={step.id}
            collection={collection}
            document={document}
            definitions={definitions}
            action={step.action}
            allowSetProperty={allowSetProperty}
            onChange={(next) => handleActionChange(step.id, next)}
            onRemove={
              steps.length > 1 ? () => handleActionRemove(step.id) : undefined
            }
          />
        ))}
        {steps.length < AutomationValidation.maxActions && (
          <div>
            <Button
              type="button"
              icon={<PlusIcon />}
              onClick={handleActionAdd}
              neutral
            >
              {t("Add an action")}
            </Button>
          </div>
        )}
      </Section>
      <Flex justify="flex-end" gap={8}>
        <Button type="button" onClick={onClose} neutral>
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? `${t("Saving")}…` : t("Save")}
        </Button>
      </Flex>
    </Form>
  );
});

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;
