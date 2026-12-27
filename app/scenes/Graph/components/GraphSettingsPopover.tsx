import { SettingsIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { GraphSettings } from "~/scenes/Graph/graph";
import { defaultGraphSettings } from "~/scenes/Graph/graph";
import Button from "~/components/Button";
import Switch from "~/components/Switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";

/** The settings that are switches. */
type ToggleKey =
  | "showLinks"
  | "showNesting"
  | "showRelations"
  | "showOrphans"
  | "showArrows";

/** The settings that are sliders. */
type SliderKey =
  | "nodeSize"
  | "linkThickness"
  | "textFade"
  | "centerForce"
  | "repelForce"
  | "linkForce"
  | "linkDistance";

interface Props {
  /** The settings as they are. */
  settings: GraphSettings;
  /** Called with the settings that changed. */
  onChange: (changes: Partial<GraphSettings>) => void;
}

interface SliderProps {
  /** The setting. */
  name: SliderKey;
  /** What the slider is called. */
  label: string;
  /** The value from 0 to 1. */
  value: number;
  /** Called with the setting and its new value. */
  onChange: (name: SliderKey, value: number) => void;
}

function Slider({ name, label, value, onChange }: SliderProps) {
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onChange(name, Number(event.currentTarget.value) / 100);
  };

  return (
    <SliderRow>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(value * 100)}
        aria-label={label}
        onChange={handleChange}
      />
    </SliderRow>
  );
}

/**
 * The button and the box with the settings of the graph: which connections
 * and documents show, how they look, and how strong the forces are that place
 * them. A change shows in the graph at once.
 *
 * @param props the settings and the handler for changes.
 * @returns the button, with the box when it is open.
 */
export function GraphSettingsPopover({ settings, onChange }: Props) {
  const { t } = useTranslation();

  const handleSlider = React.useCallback(
    (name: SliderKey, value: number) => onChange({ [name]: value }),
    [onChange]
  );

  const handleReset = React.useCallback(
    () =>
      onChange({ ...defaultGraphSettings, showLegend: settings.showLegend }),
    [onChange, settings.showLegend]
  );

  const toggles: [ToggleKey, string][] = [
    ["showLinks", t("Links in the text")],
    ["showNesting", t("Nesting")],
    ["showRelations", t("Relations")],
    ["showOrphans", t("Documents without connections")],
  ];
  const display: [SliderKey, string][] = [
    ["nodeSize", t("Dot size")],
    ["linkThickness", t("Line thickness")],
    ["textFade", t("Zoom at which titles show")],
  ];
  const forces: [SliderKey, string][] = [
    ["centerForce", t("Pull to the middle")],
    ["repelForce", t("Push between documents")],
    ["linkForce", t("Pull of a connection")],
    ["linkDistance", t("Length of a connection")],
  ];

  return (
    <Popover>
      <PopoverTrigger>
        <Button icon={<SettingsIcon />} neutral>
          {t("Settings")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("Graph settings")}
        width={300}
        side="bottom"
        align="end"
        scrollable
      >
        <Section>
          <Title>{t("Filters")}</Title>
          {toggles.map(([name, label]) => (
            <Switch
              key={name}
              label={label}
              labelPosition="right"
              inForm={false}
              checked={settings[name]}
              onChange={(checked) => onChange({ [name]: checked })}
            />
          ))}
        </Section>
        <Section>
          <Title>{t("Display")}</Title>
          <Switch
            label={t("Arrows")}
            labelPosition="right"
            inForm={false}
            checked={settings.showArrows}
            onChange={(checked) => onChange({ showArrows: checked })}
          />
          {display.map(([name, label]) => (
            <Slider
              key={name}
              name={name}
              label={label}
              value={settings[name]}
              onChange={handleSlider}
            />
          ))}
        </Section>
        <Section>
          <Title>{t("Forces")}</Title>
          {forces.map(([name, label]) => (
            <Slider
              key={name}
              name={name}
              label={label}
              value={settings[name]}
              onChange={handleSlider}
            />
          ))}
        </Section>
        <Button neutral onClick={handleReset}>
          {t("Restore defaults")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
`;

const Title = styled.h3`
  margin: 0;
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
`;

const SliderRow = styled.label`
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: ${s("textSecondary")};
  font-size: 14px;

  input {
    width: 100%;
    margin: 0;
    accent-color: ${s("accent")};
    cursor: var(--pointer);
  }
`;
