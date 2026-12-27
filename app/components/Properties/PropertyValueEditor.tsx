import { observer } from "mobx-react";
import { CheckmarkIcon, OpenIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type {
  PropertyDefinition,
  PropertyOption,
  PropertyValue,
} from "@shared/types";
import { PropertyType } from "@shared/types";
import {
  formatLocation,
  isUrlValue,
  parseLocation,
} from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import { Avatar, AvatarSize } from "~/components/Avatar";
import NudeButton from "~/components/NudeButton";
import Time from "~/components/Time";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";

/** The most search results shown in a user or document picker. */
const maxResults = 8;

interface Props {
  /** The definition of the property. */
  definition: PropertyDefinition;
  /**
   * The current value. For a calculated property this is the calculated
   * value, see `propertyValueOf`.
   */
  value: PropertyValue | undefined;
  /** Called with the new value, null clears the property. */
  onChange: (value: PropertyValue) => void;
  /** Whether the value can be changed. */
  readOnly?: boolean;
  /** Adds an option to the property, if the user may. */
  onCreateOption?: (name: string) => Promise<PropertyOption | undefined>;
  /** The text shown when there is no value. */
  placeholder?: string;
  /** Whether numbers align to the end, as in a table column. */
  alignNumbers?: boolean;
}

/**
 * Shows the value of a document property, and lets the user change it with a
 * control that fits the type of the property.
 *
 * @param props the definition, the value and the change handler.
 * @returns the editor for the value.
 */
export const PropertyValueEditor = observer(function PropertyValueEditor_({
  definition,
  value,
  onChange,
  readOnly = false,
  onCreateOption,
  placeholder,
  alignNumbers = false,
}: Props) {
  const { t } = useTranslation();
  const empty = placeholder ?? (readOnly ? "" : t("Empty"));

  switch (definition.type) {
    case PropertyType.Checkbox:
      return (
        <Checkbox
          type="checkbox"
          aria-label={definition.name}
          checked={value === true}
          disabled={readOnly}
          onChange={(event) => onChange(event.currentTarget.checked || null)}
        />
      );

    case PropertyType.Date:
      if (readOnly) {
        return <Static>{formatDay(value)}</Static>;
      }
      return (
        <DateInput
          type="date"
          aria-label={definition.name}
          value={typeof value === "string" ? value : ""}
          readOnly={readOnly}
          onChange={(event) => onChange(event.currentTarget.value || null)}
        />
      );

    case PropertyType.Select:
    case PropertyType.MultiSelect:
      return (
        <OptionPicker
          definition={definition}
          value={value}
          onChange={onChange}
          readOnly={readOnly}
          onCreateOption={onCreateOption}
          placeholder={empty}
        />
      );

    case PropertyType.User:
      return (
        <UserPicker
          definition={definition}
          value={value}
          onChange={onChange}
          readOnly={readOnly}
          placeholder={empty}
        />
      );

    case PropertyType.CreatedBy:
    case PropertyType.UpdatedBy:
      return (
        <UserPicker
          definition={definition}
          value={value}
          onChange={onChange}
          readOnly
          placeholder=""
        />
      );

    case PropertyType.Location:
      if (readOnly) {
        return <Static>{formatPlace(value)}</Static>;
      }
      return (
        <TextValue
          definition={definition}
          value={value}
          onChange={onChange}
          placeholder={empty}
        />
      );

    case PropertyType.CreatedAt:
    case PropertyType.UpdatedAt:
      return (
        <Static>
          {typeof value === "string" && <Time dateTime={value} addSuffix />}
        </Static>
      );

    case PropertyType.UniqueId:
      return (
        <Static title={t("Assigned automatically")}>
          {typeof value === "number"
            ? `${definition.prefix ? `${definition.prefix}-` : ""}${value}`
            : ""}
        </Static>
      );

    case PropertyType.Formula:
      return typeof value === "boolean" ? (
        <Checkbox
          type="checkbox"
          aria-label={definition.name}
          checked={value}
          disabled
        />
      ) : (
        <Static
          title={t("Calculated by a formula")}
          $end={alignNumbers && typeof value === "number"}
        >
          {typeof value === "number" ? formatNumber(value) : (value ?? "")}
        </Static>
      );

    case PropertyType.Relation:
      return (
        <RelationPicker
          definition={definition}
          value={value}
          onChange={onChange}
          readOnly={readOnly}
          placeholder={empty}
        />
      );

    case PropertyType.Rollup:
      return (
        <Static
          title={t("Calculated from the related documents")}
          $end={alignNumbers && typeof value === "number"}
        >
          {typeof value === "number" ? formatNumber(value) : (value ?? "")}
        </Static>
      );

    default:
      return (
        <TextValue
          definition={definition}
          value={value}
          onChange={onChange}
          readOnly={readOnly}
          placeholder={empty}
          alignNumbers={alignNumbers}
        />
      );
  }
});

/**
 * Format a number for display, without trailing noise from calculations.
 *
 * @param value the number.
 * @returns the number as text.
 */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(
    value
  );
}

type PickerProps = Pick<
  Props,
  | "definition"
  | "value"
  | "onChange"
  | "readOnly"
  | "onCreateOption"
  | "alignNumbers"
> & {
  placeholder: string;
};

/** A stored day, such as 2026-12-05, as the reader writes dates. */
function formatDay(value: PropertyValue | undefined): string {
  if (typeof value !== "string" || !value) {
    return "";
  }
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** A stored place by its name, or by its coordinates when it has none. */
function formatPlace(value: PropertyValue | undefined): string {
  const location = parseLocation(value);
  if (!location) {
    return "";
  }
  return location.name || `${location.lat}, ${location.lng}`;
}

/** An input for text, number and link values, saved on blur or Enter. */
function TextValue({
  definition,
  value,
  onChange,
  readOnly,
  placeholder,
  alignNumbers,
}: PickerProps) {
  const { t } = useTranslation();
  const stored =
    value === null || value === undefined || Array.isArray(value)
      ? ""
      : String(value);
  const [draft, setDraft] = React.useState(stored);
  const [isEditing, setEditing] = React.useState(false);
  const discard = React.useRef(false);
  const isNumber = definition.type === PropertyType.Number;
  const isUrl = definition.type === PropertyType.Url;
  const isLocation = definition.type === PropertyType.Location;

  const commit = () => {
    setEditing(false);

    // Escape leaves the field without saving what was typed.
    if (discard.current) {
      discard.current = false;
      return;
    }
    const text = draft.trim();
    if (text === stored) {
      setDraft(stored);
      return;
    }
    if (!text) {
      onChange(null);
      return;
    }
    if (isNumber) {
      const number = Number(text.replace(",", "."));
      if (!Number.isFinite(number)) {
        toast.error(t("{{ name }} must be a number.", definition));
        setDraft(stored);
        return;
      }
      onChange(number);
      return;
    }
    if (isLocation) {
      const location = parseLocation(text);
      if (!location) {
        toast.error(
          t(
            "{{ name }} must be a latitude and a longitude, such as 52.37,4.9 Amsterdam.",
            definition
          )
        );
        setDraft(stored);
        return;
      }
      onChange(formatLocation(location));
      return;
    }
    if (isUrl && !isUrlValue(text)) {
      toast.error(
        t("{{ name }} must be a link that starts with https://.", definition)
      );
      setDraft(stored);
      return;
    }
    onChange(text);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    }
    if (event.key === "Escape") {
      discard.current = true;
      event.currentTarget.blur();
    }
  };

  return (
    <TextWrapper>
      <TextInput
        type="text"
        inputMode={isNumber ? "decimal" : isUrl ? "url" : "text"}
        aria-label={definition.name}
        value={
          isEditing
            ? draft
            : isNumber && stored
              ? formatNumber(Number(stored))
              : stored
        }
        placeholder={placeholder}
        readOnly={readOnly}
        maxLength={PropertyValidation.maxTextLength}
        $numeric={isNumber && !!alignNumbers}
        onFocus={() => {
          setDraft(stored);
          setEditing(true);
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
      {isUrl && stored && isUrlValue(stored) && (
        <Tooltip content={t("Open link")}>
          <OpenLink
            href={stored}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("Open link")}
          >
            <OpenIcon size={16} />
          </OpenLink>
        </Tooltip>
      )}
    </TextWrapper>
  );
}

/** A picker for the options of a select or multi-select property. */
function OptionPicker({
  definition,
  value,
  onChange,
  readOnly,
  onCreateOption,
  placeholder,
}: PickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const isMulti = definition.type === PropertyType.MultiSelect;
  const options = definition.options ?? [];
  const selectedIds = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  const selected = options.filter((option) => selectedIds.includes(option.id));
  const lower = query.trim().toLowerCase();
  const matches = options.filter((option) =>
    option.name.toLowerCase().includes(lower)
  );
  const canCreate =
    !!onCreateOption &&
    !!lower &&
    !options.some((option) => option.name.toLowerCase() === lower);

  const toggle = (id: string) => {
    if (!isMulti) {
      onChange(selectedIds.includes(id) ? null : id);
      setOpen(false);
      return;
    }
    const next = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
    onChange(next.length ? next : null);
  };

  const handleCreate = async () => {
    const option = await onCreateOption?.(query.trim());
    setQuery("");
    if (option) {
      toggle(option.id);
    }
  };

  const chips = selected.length ? (
    selected.map((option) => (
      <Chip key={option.id} $color={option.color}>
        {option.name}
      </Chip>
    ))
  ) : (
    <Placeholder>{placeholder}</Placeholder>
  );

  if (readOnly) {
    return <Chips>{chips}</Chips>;
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <PopoverTrigger>
        <ValueButton aria-label={definition.name}>
          <Chips>{chips}</Chips>
        </ValueButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={definition.name}
        width={240}
        side="bottom"
        align="start"
        shrink
      >
        <PickerInput
          type="text"
          aria-label={t("Search options")}
          placeholder={
            onCreateOption ? t("Search or create an option…") : t("Search…")
          }
          value={query}
          maxLength={PropertyValidation.maxNameLength}
          autoFocus
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && canCreate) {
              void handleCreate();
            }
          }}
        />
        <Results role="listbox" aria-label={definition.name}>
          {matches.map((option) => (
            <Result
              key={option.id}
              role="option"
              aria-selected={selectedIds.includes(option.id)}
              onClick={() => toggle(option.id)}
            >
              <Chip $color={option.color}>{option.name}</Chip>
              {selectedIds.includes(option.id) && <CheckmarkIcon size={18} />}
            </Result>
          ))}
          {canCreate && (
            <Result role="option" onClick={handleCreate}>
              <span>
                {t("Create")} <strong>{query.trim()}</strong>
              </span>
            </Result>
          )}
          {!matches.length && !canCreate && <Hint>{t("No options")}</Hint>}
        </Results>
      </PopoverContent>
    </Popover>
  );
}

/** A picker for a user of the workspace. */
const UserPicker = observer(function UserPicker_({
  definition,
  value,
  onChange,
  readOnly,
  placeholder,
}: PickerProps) {
  const { t } = useTranslation();
  const { users } = useStores();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const userId = typeof value === "string" ? value : undefined;
  const user = userId ? users.get(userId) : undefined;

  React.useEffect(() => {
    if (userId && !users.get(userId)) {
      void users.fetch(userId).catch(() => undefined);
    }
  }, [users, userId]);

  React.useEffect(() => {
    if (open) {
      void users.fetchPage({ query, limit: 25 }).catch(() => undefined);
    }
  }, [users, open, query]);

  const lower = query.trim().toLowerCase();
  const matches = users.activeOrInvited
    .filter((item) => item.name.toLowerCase().includes(lower))
    .slice(0, maxResults);

  const label = user ? (
    <Person>
      <Avatar model={user} size={AvatarSize.Small} />
      {user.name}
    </Person>
  ) : (
    <Placeholder>{userId ? t("Unknown user") : placeholder}</Placeholder>
  );

  if (readOnly) {
    return <Chips>{label}</Chips>;
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <PopoverTrigger>
        <ValueButton aria-label={definition.name}>{label}</ValueButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={definition.name}
        width={240}
        side="bottom"
        align="start"
        shrink
      >
        <PickerInput
          type="text"
          aria-label={t("Search people")}
          placeholder={`${t("Search people")}…`}
          value={query}
          autoFocus
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <Results role="listbox" aria-label={definition.name}>
          {matches.map((item) => (
            <Result
              key={item.id}
              role="option"
              aria-selected={item.id === userId}
              onClick={() => {
                onChange(item.id === userId ? null : item.id);
                setOpen(false);
              }}
            >
              <Person>
                <Avatar model={item} size={AvatarSize.Small} />
                {item.name}
              </Person>
              {item.id === userId && <CheckmarkIcon size={18} />}
            </Result>
          ))}
          {!matches.length && <Hint>{t("No people found")}</Hint>}
        </Results>
      </PopoverContent>
    </Popover>
  );
});

/** A picker for the documents that a relation property links to. */
const RelationPicker = observer(function RelationPicker_({
  definition,
  value,
  onChange,
  readOnly,
  placeholder,
}: PickerProps) {
  const { t } = useTranslation();
  const { documents } = useStores();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<string[]>([]);
  const ids = React.useMemo(() => (Array.isArray(value) ? value : []), [value]);
  const missing = ids.filter((id) => !documents.get(id)).join(",");
  const targetId = definition.relation?.collectionId;

  // The documents of the related collection are offered before a search.
  React.useEffect(() => {
    if (open && targetId) {
      void documents
        .fetchPage({ collectionId: targetId })
        .catch(() => undefined);
    }
  }, [documents, open, targetId]);

  // Related documents that the user cannot read stay hidden.
  React.useEffect(() => {
    for (const id of missing ? missing.split(",") : []) {
      void documents.fetch(id).catch(() => undefined);
    }
  }, [documents, missing]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const found = query.trim()
          ? await documents.searchTitles({
              query: query.trim(),
              filters: targetId
                ? [{ field: "collectionId", operator: "eq", value: targetId }]
                : undefined,
            })
          : [];
        if (!cancelled) {
          setResults(found.map((result) => result.document.id));
        }
      } catch {
        // The picker keeps the previous results.
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [documents, open, query, targetId]);

  const toggle = (id: string) => {
    const next = ids.includes(id)
      ? ids.filter((item) => item !== id)
      : [...ids, id];
    onChange(next.length ? next : null);
  };

  const related = ids.map((id) => documents.get(id)).filter((d) => !!d);
  const candidates = (
    query.trim()
      ? results
      : (targetId
          ? documents.recentlyUpdatedInCollection(targetId)
          : documents.recentlyUpdated
        ).map((d) => d.id)
  )
    .map((id) => documents.get(id))
    .filter((d) => !!d && (!targetId || d.collectionId === targetId))
    .slice(0, maxResults);

  const links = related.length ? (
    related.map((document) =>
      document ? (
        <DocumentLink
          key={document.id}
          to={document.path}
          onClick={(event) => event.stopPropagation()}
        >
          {document.displayTitle}
        </DocumentLink>
      ) : null
    )
  ) : (
    <Placeholder>{placeholder}</Placeholder>
  );

  if (readOnly) {
    return <Chips>{links}</Chips>;
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <PopoverTrigger>
        <ValueButton aria-label={definition.name}>
          <Chips>{links}</Chips>
        </ValueButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={definition.name}
        width={280}
        side="bottom"
        align="start"
        shrink
      >
        <PickerInput
          type="text"
          aria-label={t("Search documents")}
          placeholder={`${t("Search documents")}…`}
          value={query}
          autoFocus
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <Results role="listbox" aria-label={definition.name}>
          {related.map((document) =>
            document ? (
              <Result
                key={document.id}
                role="option"
                aria-selected
                onClick={() => toggle(document.id)}
              >
                <span>{document.displayTitle}</span>
                <CheckmarkIcon size={18} />
              </Result>
            ) : null
          )}
          {candidates.map((document) =>
            document && !ids.includes(document.id) ? (
              <Result
                key={document.id}
                role="option"
                aria-selected={false}
                onClick={() => toggle(document.id)}
              >
                <span>{document.displayTitle}</span>
              </Result>
            ) : null
          )}
          {!related.length && !candidates.length && (
            <Hint>{t("No documents found")}</Hint>
          )}
        </Results>
      </PopoverContent>
    </Popover>
  );
});

const Placeholder = styled.span`
  color: ${s("placeholder")};
`;

const Static = styled.span<{ $end?: boolean }>`
  display: block;
  text-align: ${(props) => (props.$end ? "end" : "start")};
  min-height: 28px;
  padding: 4px 6px;
  line-height: 20px;
  color: ${s("textSecondary")};
  font-variant-numeric: tabular-nums;
`;

const TextWrapper = styled.span`
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
`;

const TextInput = styled.input<{ $numeric: boolean }>`
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: 4px;
  outline: none;
  background: transparent;
  color: ${s("text")};
  font: inherit;
  text-align: ${(props) => (props.$numeric ? "end" : "start")};
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;

  &::placeholder {
    color: ${s("placeholder")};
  }

  &:not(:read-only):hover {
    background: ${s("backgroundSecondary")};
  }

  &:not(:read-only):focus {
    background: ${s("background")};
    box-shadow: inset 0 0 0 1px ${s("inputBorderFocused")};
  }
`;

const OpenLink = styled.a`
  display: inline-flex;
  flex-shrink: 0;
  margin-inline-start: 2px;
  color: ${s("textTertiary")};

  &:hover {
    color: ${s("text")};
  }
`;

const DateInput = styled.input`
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: 4px;
  outline: none;
  background: transparent;
  color: ${s("text")};
  font: inherit;
  color-scheme: ${(props) => (props.theme.isDark ? "dark" : "light")};

  &:not(:read-only):hover {
    background: ${s("backgroundSecondary")};
  }

  &:focus {
    box-shadow: inset 0 0 0 1px ${s("inputBorderFocused")};
  }
`;

const Checkbox = styled.input`
  width: 16px;
  height: 16px;
  margin: 6px;
  accent-color: ${s("accent")};
`;

const ValueButton = styled(NudeButton)`
  display: flex;
  align-items: center;
  width: 100%;
  height: auto;
  min-height: 28px;
  padding: 2px 6px;
  border-radius: 4px;
  text-align: start;
  font: inherit;
  line-height: 20px;
  color: ${s("text")};

  &:hover,
  &[aria-expanded="true"] {
    background: ${s("backgroundSecondary")};
  }
`;

const Chips = styled.span`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  min-width: 0;
`;

/** A colored label for an option of a select property. */
export const Chip = styled.span<{ $color: string }>`
  display: inline-block;
  max-width: 100%;
  padding: 0 8px;
  border-radius: 4px;
  background: color-mix(in srgb, ${(props) => props.$color} 24%, transparent);
  color: ${s("text")};
  font-size: 13px;
  line-height: 22px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const Person = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

const DocumentLink = styled(Link)`
  max-width: 100%;
  color: ${s("text")};
  text-decoration: underline;
  text-decoration-color: ${s("divider")};
  text-underline-offset: 3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &:hover {
    text-decoration-color: ${s("textSecondary")};
  }

  &:not(:last-child)::after {
    content: ",";
  }
`;

const PickerInput = styled.input`
  display: block;
  width: calc(100% - 16px);
  height: 30px;
  margin: 2px 8px 6px;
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

const Results = styled.div`
  max-height: 240px;
  overflow-y: auto;
  padding: 0 6px;
`;

const Result = styled(NudeButton)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: auto;
  min-height: 30px;
  padding: 3px 6px;
  border-radius: 4px;
  text-align: start;
  font-size: 14px;
  line-height: 20px;
  color: ${s("textSecondary")};

  > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;

const Hint = styled.div`
  padding: 6px;
  color: ${s("textTertiary")};
  font-size: 13px;
`;
