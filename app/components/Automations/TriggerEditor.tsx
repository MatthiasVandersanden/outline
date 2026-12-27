import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type {
  AutomationTrigger,
  PropertyDefinition,
  PropertyValue,
  ScheduleTrigger,
} from "@shared/types";
import { AutomationInterval, AutomationTriggerType } from "@shared/types";
import { unicodeCLDRtoBCP47 } from "@shared/utils/date";
import { InputSelect, type Option } from "~/components/InputSelect";
import { PropertyValueEditor } from "~/components/Properties/PropertyValueEditor";
import Text from "~/components/Text";
import useUserLocale from "~/hooks/useUserLocale";
import { Row, ValueBox } from "./components";

/** How a property trigger looks at the new value of the property. */
enum Condition {
  Any = "any",
  Value = "value",
  Cleared = "cleared",
}

interface Props {
  /** The properties that a trigger can watch. */
  definitions: PropertyDefinition[];
  /** The trigger that is edited. */
  trigger: AutomationTrigger;
  /** Called with the changed trigger. */
  onChange: (trigger: AutomationTrigger) => void;
}

const hours = Array.from({ length: 24 }, (_, hour) => hour);
const weekdays = Array.from({ length: 7 }, (_, day) => day);
const daysOfMonth = Array.from({ length: 31 }, (_, day) => day + 1);

/**
 * The time zone of the browser, which new schedules use.
 *
 * @returns the IANA name of the time zone.
 */
export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function conditionOf(trigger: AutomationTrigger): Condition {
  if (
    trigger.type !== AutomationTriggerType.PropertyChanged ||
    trigger.to === undefined
  ) {
    return Condition.Any;
  }
  return trigger.to === null ? Condition.Cleared : Condition.Value;
}

/**
 * The "When" part of an automation: the kind of trigger and its settings.
 *
 * @param props the properties of the collection, the trigger and the change
 * handler.
 * @returns the form fields of the trigger.
 */
export function TriggerEditor({ definitions, trigger, onChange }: Props) {
  const { t } = useTranslation();
  const language = useUserLocale();
  const locale = language ? unicodeCLDRtoBCP47(language) : undefined;

  const typeOptions: Option[] = useMemo(
    () => [
      {
        type: "item",
        value: AutomationTriggerType.PropertyChanged,
        label: t("A property changes"),
      },
      {
        type: "item",
        value: AutomationTriggerType.DocumentCreated,
        label: t("A document is published"),
      },
      {
        type: "item",
        value: AutomationTriggerType.Schedule,
        label: t("On a schedule"),
      },
    ],
    [t]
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

  const conditionOptions: Option[] = useMemo(
    () => [
      { type: "item", value: Condition.Any, label: t("To any value") },
      { type: "item", value: Condition.Value, label: t("To a set value") },
      { type: "item", value: Condition.Cleared, label: t("To empty") },
    ],
    [t]
  );

  const intervalOptions: Option[] = useMemo(
    () => [
      { type: "item", value: AutomationInterval.Daily, label: t("Every day") },
      {
        type: "item",
        value: AutomationInterval.Weekly,
        label: t("Every week"),
      },
      {
        type: "item",
        value: AutomationInterval.Monthly,
        label: t("Every month"),
      },
    ],
    [t]
  );

  const hourOptions: Option[] = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
    });
    return hours.map((hour) => ({
      type: "item",
      value: String(hour),
      label: format.format(new Date(2000, 0, 1, hour)),
    }));
  }, [locale]);

  const weekdayOptions: Option[] = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      timeZone: "UTC",
    });

    // 1 January 2023 was a Sunday.
    return weekdays.map((day) => ({
      type: "item",
      value: String(day),
      label: format.format(new Date(Date.UTC(2023, 0, 1 + day))),
    }));
  }, [locale]);

  const dayOptions: Option[] = useMemo(
    () =>
      daysOfMonth.map((day) => ({
        type: "item",
        value: String(day),
        label: String(day),
      })),
    []
  );

  const handleTypeChange = (value: string) => {
    if (value === trigger.type) {
      return;
    }
    if (value === AutomationTriggerType.PropertyChanged) {
      onChange({
        type: AutomationTriggerType.PropertyChanged,
        propertyId: definitions[0]?.id ?? "",
      });
      return;
    }
    if (value === AutomationTriggerType.Schedule) {
      onChange({
        type: AutomationTriggerType.Schedule,
        interval: AutomationInterval.Weekly,
        hour: 9,
        weekday: 1,
        timezone: browserTimezone(),
      });
      return;
    }
    onChange({ type: AutomationTriggerType.DocumentCreated });
  };

  const handlePropertyChange = (propertyId: string) => {
    onChange({ type: AutomationTriggerType.PropertyChanged, propertyId });
  };

  const handleConditionChange = (value: string) => {
    if (trigger.type !== AutomationTriggerType.PropertyChanged) {
      return;
    }
    const { propertyId } = trigger;
    if (value === Condition.Any) {
      onChange({ type: trigger.type, propertyId });
      return;
    }

    // An empty text stands for a value that is not chosen yet.
    onChange({
      type: trigger.type,
      propertyId,
      to: value === Condition.Cleared ? null : "",
    });
  };

  const handleValueChange = (to: PropertyValue) => {
    if (trigger.type !== AutomationTriggerType.PropertyChanged) {
      return;
    }
    onChange({ ...trigger, to: to ?? "" });
  };

  const handleScheduleChange = (changes: Partial<ScheduleTrigger>) => {
    if (trigger.type !== AutomationTriggerType.Schedule) {
      return;
    }
    const { type, hour, timezone } = trigger;
    const interval = changes.interval ?? trigger.interval;

    // Only the day field of the chosen interval is kept.
    onChange({
      type,
      interval,
      hour: changes.hour ?? hour,
      timezone,
      ...(interval === AutomationInterval.Weekly
        ? { weekday: changes.weekday ?? trigger.weekday ?? 1 }
        : {}),
      ...(interval === AutomationInterval.Monthly
        ? { dayOfMonth: changes.dayOfMonth ?? trigger.dayOfMonth ?? 1 }
        : {}),
    });
  };

  const watched =
    trigger.type === AutomationTriggerType.PropertyChanged
      ? definitions.find((definition) => definition.id === trigger.propertyId)
      : undefined;
  const condition = conditionOf(trigger);

  return (
    <>
      <InputSelect
        options={typeOptions}
        value={trigger.type}
        onChange={handleTypeChange}
        label={t("Trigger")}
        labelHidden
      />
      {trigger.type === AutomationTriggerType.PropertyChanged &&
        (definitions.length === 0 ? (
          <Text as="p" type="secondary" size="small">
            {t("This collection has no properties yet.")}
          </Text>
        ) : (
          <Row>
            <InputSelect
              options={propertyOptions}
              value={trigger.propertyId}
              onChange={handlePropertyChange}
              label={t("Property")}
              labelHidden
            />
            <InputSelect
              options={conditionOptions}
              value={condition}
              onChange={handleConditionChange}
              label={t("Condition")}
              labelHidden
            />
            {condition === Condition.Value && watched && (
              <ValueBox>
                <PropertyValueEditor
                  definition={watched}
                  value={trigger.to}
                  onChange={handleValueChange}
                  placeholder={t("Choose a value")}
                />
              </ValueBox>
            )}
          </Row>
        ))}
      {trigger.type === AutomationTriggerType.Schedule && (
        <>
          <Row>
            <InputSelect
              options={intervalOptions}
              value={trigger.interval}
              onChange={(value) =>
                handleScheduleChange({
                  interval:
                    Object.values(AutomationInterval).find(
                      (item) => item === value
                    ) ?? trigger.interval,
                })
              }
              label={t("Repeat")}
              labelHidden
            />
            {trigger.interval === AutomationInterval.Weekly && (
              <InputSelect
                options={weekdayOptions}
                value={String(trigger.weekday ?? 1)}
                onChange={(value) =>
                  handleScheduleChange({ weekday: Number(value) })
                }
                label={t("Day of the week")}
                labelHidden
              />
            )}
            {trigger.interval === AutomationInterval.Monthly && (
              <InputSelect
                options={dayOptions}
                value={String(trigger.dayOfMonth ?? 1)}
                onChange={(value) =>
                  handleScheduleChange({ dayOfMonth: Number(value) })
                }
                label={t("Day of the month")}
                labelHidden
              />
            )}
            <InputSelect
              options={hourOptions}
              value={String(trigger.hour)}
              onChange={(value) =>
                handleScheduleChange({ hour: Number(value) })
              }
              label={t("Time")}
              labelHidden
            />
          </Row>
          <Text as="p" type="tertiary" size="small">
            {t("Times are in the {{ timezone }} time zone.", {
              timezone: trigger.timezone,
            })}
          </Text>
        </>
      )}
    </>
  );
}
