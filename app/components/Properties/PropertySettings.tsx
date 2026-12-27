import { observer } from "mobx-react";
import { CloseIcon, PlusIcon, TrashIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, RelationConfig } from "@shared/types";
import { PropertyType, RollupAggregate } from "@shared/types";
import { evaluatePropertyFormula } from "@shared/utils/propertyFormula";
import { PropertyValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import NudeButton from "~/components/NudeButton";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import { usePropertyTypeNames, useRollupAggregateNames } from "./propertyTypes";

interface SettingsProps {
  /** The collection that defines the property. */
  collection: Collection;
  /** The property to change. */
  definition: PropertyDefinition;
  /** Called after the property was deleted. */
  onDelete?: () => void;
}

/**
 * The settings of a property: its name, the options of a select property,
 * the configuration of a rollup property, and a button to delete it.
 *
 * @param props the collection and the property.
 * @returns the settings form.
 */
export const PropertySettings = observer(function PropertySettings_({
  collection,
  definition,
  onDelete,
}: SettingsProps) {
  const { t } = useTranslation();
  const typeNames = usePropertyTypeNames();
  const aggregateNames = useRollupAggregateNames();
  const [name, setName] = React.useState(definition.name);
  const [option, setOption] = React.useState("");
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const options = definition.options ?? [];
  const hasOptions =
    definition.type === PropertyType.Select ||
    definition.type === PropertyType.MultiSelect;
  const relations = collection.propertyDefinitions.filter(
    (d) => d.type === PropertyType.Relation
  );
  const targets = collection.propertyDefinitions.filter(
    (d) => d.type !== PropertyType.Rollup && d.type !== PropertyType.Relation
  );
  const rollup = definition.rollup ?? {
    relationId: relations[0]?.id ?? "",
    propertyId: null,
    aggregate: RollupAggregate.Count,
  };

  const save = React.useCallback(
    async (patch: Partial<Omit<PropertyDefinition, "id" | "type">>) => {
      try {
        await collection.updateProperty(definition.id, patch);
      } catch {
        toast.error(t("The property could not be saved."));
      }
    },
    [collection, definition.id, t]
  );

  const handleRelationChange = React.useCallback(
    (relation: RelationConfig) => {
      void save({ relation });
    },
    [save]
  );

  const handleNameBlur = () => {
    const next = name.trim();
    if (!next) {
      setName(definition.name);
      return;
    }
    if (next !== definition.name) {
      void save({ name: next });
    }
  };

  const handleAddOption = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = option.trim();
    if (!next) {
      return;
    }
    if (options.length >= PropertyValidation.maxOptions) {
      toast.error(t("This property has the most options it can have."));
      return;
    }
    setOption("");
    try {
      await collection.addPropertyOption(definition.id, next);
    } catch {
      toast.error(t("The property could not be saved."));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await collection.removeProperty(definition.id);
      onDelete?.();
    } catch {
      toast.error(t("The property could not be deleted."));
    }
  };

  return (
    <Flex column gap={10}>
      <Field>
        <FieldLabel htmlFor={`property-name-${definition.id}`}>
          {t("Name")}
        </FieldLabel>
        <TextField
          id={`property-name-${definition.id}`}
          type="text"
          value={name}
          maxLength={PropertyValidation.maxNameLength}
          onChange={(event) => setName(event.currentTarget.value)}
          onBlur={handleNameBlur}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
      </Field>
      <Text type="tertiary" size="small">
        {t("Type")}: {typeNames[definition.type]}
      </Text>

      {hasOptions && (
        <Field>
          <FieldLabel as="span">{t("Options")}</FieldLabel>
          {options.map((item) => (
            <OptionRow key={item.id}>
              <Dot style={{ background: item.color }} />
              <TextField
                type="text"
                aria-label={t("Option name")}
                defaultValue={item.name}
                maxLength={PropertyValidation.maxNameLength}
                onBlur={(event) => {
                  const next = event.currentTarget.value.trim();
                  if (next && next !== item.name) {
                    void save({
                      options: options.map((o) =>
                        o.id === item.id ? { ...o, name: next } : o
                      ),
                    });
                  }
                }}
              />
              <Tooltip content={t("Delete option")}>
                <IconButton
                  aria-label={t("Delete option {{ name }}", item)}
                  onClick={() =>
                    save({ options: options.filter((o) => o.id !== item.id) })
                  }
                >
                  <CloseIcon size={16} />
                </IconButton>
              </Tooltip>
            </OptionRow>
          ))}
          <form onSubmit={handleAddOption}>
            <OptionRow>
              <PlusIcon size={16} />
              <TextField
                type="text"
                aria-label={t("New option")}
                placeholder={t("Add an option…")}
                value={option}
                maxLength={PropertyValidation.maxNameLength}
                onChange={(event) => setOption(event.currentTarget.value)}
              />
            </OptionRow>
          </form>
        </Field>
      )}

      {definition.type === PropertyType.Rollup &&
        (relations.length === 0 ? (
          <Text type="secondary" size="small">
            {t(
              "Add a relation property first. A rollup combines the documents of a relation."
            )}
          </Text>
        ) : (
          <>
            <Field>
              <FieldLabel htmlFor={`rollup-relation-${definition.id}`}>
                {t("Relation")}
              </FieldLabel>
              <SelectField
                id={`rollup-relation-${definition.id}`}
                value={rollup.relationId}
                onChange={(event) =>
                  save({
                    rollup: {
                      ...rollup,
                      relationId: event.currentTarget.value,
                    },
                  })
                }
              >
                {relations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field>
              <FieldLabel htmlFor={`rollup-property-${definition.id}`}>
                {t("Property")}
              </FieldLabel>
              <SelectField
                id={`rollup-property-${definition.id}`}
                value={rollup.propertyId ?? ""}
                onChange={(event) =>
                  save({
                    rollup: {
                      ...rollup,
                      propertyId: event.currentTarget.value || null,
                    },
                  })
                }
              >
                <option value="">{t("None")}</option>
                {targets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field>
              <FieldLabel htmlFor={`rollup-aggregate-${definition.id}`}>
                {t("Calculate")}
              </FieldLabel>
              <SelectField
                id={`rollup-aggregate-${definition.id}`}
                value={rollup.aggregate}
                onChange={(event) => {
                  const aggregate = Object.values(RollupAggregate).find(
                    (value) => value === event.currentTarget.value
                  );
                  if (aggregate) {
                    void save({ rollup: { ...rollup, aggregate } });
                  }
                }}
              >
                {Object.values(RollupAggregate).map((value) => (
                  <option key={value} value={value}>
                    {aggregateNames[value]}
                  </option>
                ))}
              </SelectField>
            </Field>
          </>
        ))}

      {definition.type === PropertyType.Relation && (
        <RelationFields
          id={definition.id}
          collection={collection}
          relation={definition.relation}
          onChange={handleRelationChange}
        />
      )}

      {definition.type === PropertyType.Formula && (
        <FormulaField
          key={definition.formula ?? ""}
          definition={definition}
          definitions={collection.propertyDefinitions}
          onSave={(formula) => save({ formula })}
        />
      )}

      {definition.type === PropertyType.UniqueId && (
        <Field>
          <FieldLabel htmlFor={`prefix-${definition.id}`}>
            {t("Prefix")}
          </FieldLabel>
          <TextField
            id={`prefix-${definition.id}`}
            type="text"
            defaultValue={definition.prefix ?? ""}
            placeholder={t("For example DOC")}
            maxLength={PropertyValidation.maxPrefixLength}
            onBlur={(event) => {
              const prefix = event.currentTarget.value
                .replace(/[^A-Za-z0-9_-]/g, "")
                .slice(0, PropertyValidation.maxPrefixLength);
              event.currentTarget.value = prefix;
              if (prefix !== (definition.prefix ?? "")) {
                void save({ prefix });
              }
            }}
          />
        </Field>
      )}

      <Button
        neutral
        danger={confirmDelete}
        icon={<TrashIcon />}
        onClick={handleDelete}
      >
        {confirmDelete ? t("Confirm delete") : t("Delete property")}
      </Button>
    </Flex>
  );
});

interface RelationFieldsProps {
  /** The id of the property, or a name for a property that is being added. */
  id: string;
  /** The collection that defines the relation. */
  collection: Collection;
  /** The configuration of the relation. */
  relation: RelationConfig | undefined;
  /** Called with the changed configuration. */
  onChange: (relation: RelationConfig) => void;
}

/**
 * The settings of a relation: the collection whose documents can be related,
 * and whether the related documents show the relation too.
 */
const RelationFields = observer(function RelationFields_({
  id,
  collection,
  relation,
  onChange,
}: RelationFieldsProps) {
  const { t } = useTranslation();
  const { collections } = useStores();
  const targetId = relation?.collectionId ?? "";
  const isTwoWay = relation?.twoWay ?? !!relation?.pairedWith;
  const canPair = !!targetId && targetId !== collection.id;

  // The server reads the collection and whether the relation shows on both
  // sides. It keeps the pairing itself, so that is never sent from here. A
  // relation that points elsewhere starts one-way, as showing it there may
  // need rights that the user does not have on the new collection.
  const handleTargetChange = React.useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      onChange({
        collectionId: event.currentTarget.value || undefined,
        twoWay: false,
      });
    },
    [onChange]
  );

  const handleTwoWayChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onChange({
        collectionId: targetId || undefined,
        twoWay: canPair && event.currentTarget.checked,
      });
    },
    [onChange, targetId, canPair]
  );

  return (
    <>
      <Field>
        <FieldLabel htmlFor={`relation-target-${id}`}>
          {t("Related to")}
        </FieldLabel>
        <SelectField
          id={`relation-target-${id}`}
          value={targetId}
          onChange={handleTargetChange}
        >
          <option value="">{t("Any document")}</option>
          {collections.orderedData.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </SelectField>
      </Field>
      <Tooltip
        content={
          canPair
            ? t(
                "Adds a property to the related collection that lists the documents that point to each document."
              )
            : t("Choose another collection to relate to first.")
        }
      >
        <CheckboxLabel>
          <input
            type="checkbox"
            checked={canPair && isTwoWay}
            disabled={!canPair}
            onChange={handleTwoWayChange}
          />
          {t("Show on related documents")}
        </CheckboxLabel>
      </Tooltip>
    </>
  );
});

interface FormulaFieldProps {
  /** The formula property. */
  definition: PropertyDefinition;
  /** The properties that the formula can refer to. */
  definitions: PropertyDefinition[];
  /** Saves the expression. */
  onSave: (formula: string) => void;
}

/** The expression of a formula property, checked as it is typed. */
function FormulaField({ definition, definitions, onSave }: FormulaFieldProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = React.useState(definition.formula ?? "");
  const names = new Set(
    definitions
      .filter((item) => item.id !== definition.id)
      .map((item) => item.name.toLowerCase())
  );

  // Only the syntax and the property names are checked here, so every
  // property reads as empty.
  const check = evaluatePropertyFormula(draft, (name) =>
    names.has(name.trim().toLowerCase()) || name.toLowerCase() === "title"
      ? null
      : undefined
  );
  const problem = !check.ok && check.kind !== "value";

  return (
    <Field>
      <FieldLabel htmlFor={`formula-${definition.id}`}>
        {t("Formula")}
      </FieldLabel>
      <FormulaInput
        id={`formula-${definition.id}`}
        value={draft}
        rows={3}
        spellCheck={false}
        placeholder={'prop("Price") * prop("Quantity")'}
        maxLength={PropertyValidation.maxFormulaLength}
        aria-invalid={problem}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (draft !== (definition.formula ?? "")) {
            onSave(draft);
          }
        }}
      />
      <Text type={problem ? "danger" : "tertiary"} size="xsmall">
        {!check.ok && problem
          ? check.message
          : t(
              'Use prop("Name") to read a property. Functions include if, concat, round, min, max and days.'
            )}
      </Text>
    </Field>
  );
}

interface NewProps {
  /** The collection to add the property to. */
  collection: Collection;
  /** Called with the new property after it was added. */
  onAdd?: (definition: PropertyDefinition) => void;
}

/**
 * A form to add a property to a collection: a name and a type.
 *
 * @param props the collection.
 * @returns the form.
 */
export const PropertyNew = observer(function PropertyNew_({
  collection,
  onAdd,
}: NewProps) {
  const { t } = useTranslation();
  const typeNames = usePropertyTypeNames();
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState(PropertyType.Text);
  const [relation, setRelation] = React.useState<RelationConfig>({});
  const [isSaving, setSaving] = React.useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      return;
    }
    if (
      collection.propertyDefinitions.length >= PropertyValidation.maxDefinitions
    ) {
      toast.error(t("This collection has the most properties it can have."));
      return;
    }

    setSaving(true);
    try {
      const definition = await collection.addProperty(name, type, relation);
      setName("");
      setRelation({});
      onAdd?.(definition);
    } catch {
      toast.error(t("The property could not be saved."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <Flex column gap={10}>
        <Field>
          <FieldLabel htmlFor="property-new-name">{t("Name")}</FieldLabel>
          <TextField
            id="property-new-name"
            type="text"
            value={name}
            placeholder={t("Property name")}
            maxLength={PropertyValidation.maxNameLength}
            autoFocus
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="property-new-type">{t("Type")}</FieldLabel>
          <SelectField
            id="property-new-type"
            value={type}
            onChange={(event) => {
              const next = Object.values(PropertyType).find(
                (value) => value === event.currentTarget.value
              );
              if (next) {
                setType(next);
              }
            }}
          >
            {Object.values(PropertyType).map((value) => (
              <option key={value} value={value}>
                {typeNames[value]}
              </option>
            ))}
          </SelectField>
        </Field>
        {type === PropertyType.Relation && (
          <RelationFields
            id="new"
            collection={collection}
            relation={relation}
            onChange={setRelation}
          />
        )}
        <Button type="submit" disabled={!name.trim() || isSaving}>
          {t("Add property")}
        </Button>
      </Flex>
    </form>
  );
});

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const FieldLabel = styled.label`
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

const TextField = styled.input`
  width: 100%;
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
`;

const FormulaInput = styled.textarea`
  width: 100%;
  padding: 6px 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  background: ${s("background")};
  color: ${s("text")};
  font-family: ${s("fontFamilyMono")};
  font-size: 13px;
  resize: vertical;

  &:focus {
    border-color: ${s("inputBorderFocused")};
    outline: none;
  }

  &[aria-invalid="true"] {
    border-color: ${s("danger")};
  }
`;

const SelectField = styled.select`
  width: 100%;
  height: 30px;
  padding: 0 6px;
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

const CheckboxLabel = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  color: ${s("textSecondary")};
  font-size: 14px;
`;

const OptionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  color: ${s("textTertiary")};
`;

const Dot = styled.span`
  flex-shrink: 0;
  width: 12px;
  height: 12px;
  margin: 0 2px;
  border-radius: 50%;
`;

const IconButton = styled(NudeButton)`
  flex-shrink: 0;
  color: ${s("textTertiary")};

  &:hover {
    color: ${s("text")};
  }
`;
