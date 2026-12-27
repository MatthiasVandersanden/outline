import { observer } from "mobx-react";
import { CloseIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import { normalizeTag, normalizeTags } from "@shared/utils/tags";
import { DocumentValidation } from "@shared/validations";
import type Document from "~/models/Document";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import NudeButton from "~/components/NudeButton";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import { tagPath } from "~/utils/routeHelpers";
import Tooltip from "~/components/Tooltip";

/** The most suggestions shown in the tag editor. */
const maxSuggestions = 8;

interface Props {
  /** The document to show the tags of. */
  document: Document;
  /** Whether the user can change the tags. */
  canUpdate: boolean;
}

/** The number of tags that show beneath the title before the rest is folded. */
export const visibleTagCount = 3;

interface ChipsProps {
  /** The document to show the tags of. */
  document: Document;
}

/**
 * The tags of a document as small chips in the line beneath its title. Each
 * tag links to the list of documents with that tag. The first few show, and
 * a button reveals the rest.
 *
 * @param props the document.
 * @returns the chips, or null if the document has no tags.
 */
export const DocumentTagChips = observer(function DocumentTagChips_({
  document,
}: ChipsProps) {
  const { t } = useTranslation();
  const [showsAll, setShowsAll] = React.useState(false);
  const { tags } = document;
  const handleShowAll = React.useCallback(() => setShowsAll(true), []);

  if (!tags.length) {
    return null;
  }

  const shown = showsAll ? tags : tags.slice(0, visibleTagCount);
  const hidden = tags.length - shown.length;

  return (
    <Chips data-document-tags>
      {shown.map((tag) => (
        <Chip key={tag} to={tagPath(tag)}>
          #{tag}
        </Chip>
      ))}
      {hidden > 0 && (
        <Tooltip content={t("Show all tags")}>
          <MoreChip aria-label={t("Show all tags")} onClick={handleShowAll}>
            +{hidden}
          </MoreChip>
        </Tooltip>
      )}
    </Chips>
  );
});

/**
 * The tags of a document with the controls to change them, for the details
 * panel. A user that can update the document can add and remove tags.
 *
 * @param props the document, and whether its tags can be changed.
 * @returns the tags and, for an editor, a field to add one.
 */
export const DocumentTagsEditor = observer(function DocumentTagsEditor_({
  document,
  canUpdate,
}: Props) {
  const { t } = useTranslation();
  const { documents } = useStores();
  const [query, setQuery] = React.useState("");
  const [known, setKnown] = React.useState<string[]>([]);
  const { tags } = document;

  const handleFocus = React.useCallback(() => {
    documents
      .fetchTags()
      .then((result) => setKnown(result.map((tag) => tag.name)))
      .catch(() => undefined);
  }, [documents]);

  const save = React.useCallback(
    async (next: string[]) => {
      try {
        await document.save({ tags: normalizeTags(next) });
      } catch {
        toast.error(t("The tags could not be saved."));
      }
    },
    [document, t]
  );

  const handleAdd = React.useCallback(
    (name: string) => {
      const tag = normalizeTag(name);
      setQuery("");
      if (!tag) {
        return;
      }
      if (tags.length >= DocumentValidation.maxTags) {
        toast.error(
          t("A document can have at most {{ count }} tags.", {
            count: DocumentValidation.maxTags,
          })
        );
        return;
      }
      void save([...tags, tag]);
    },
    [tags, save, t]
  );

  const handleRemove = React.useCallback(
    (name: string) => {
      void save(tags.filter((tag) => tag !== name));
    },
    [tags, save]
  );

  const handleQueryChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setQuery(event.currentTarget.value);
    },
    []
  );

  const handleSubmit = React.useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      handleAdd(query);
    },
    [handleAdd, query]
  );

  if (!canUpdate) {
    return tags.length ? (
      <Flex gap={6} wrap>
        {tags.map((tag) => (
          <Tag key={tag} to={tagPath(tag)}>
            #{tag}
          </Tag>
        ))}
      </Flex>
    ) : (
      <Text type="tertiary" size="small">
        {t("This document has no tags.")}
      </Text>
    );
  }

  const lower = normalizeTag(query).toLowerCase();
  const used = new Set(tags.map((tag) => tag.toLowerCase()));
  const suggestions = lower
    ? known
        .filter(
          (tag) =>
            !used.has(tag.toLowerCase()) && tag.toLowerCase().includes(lower)
        )
        .slice(0, maxSuggestions)
    : emptySuggestions;
  const canCreate =
    !!lower &&
    !used.has(lower) &&
    !suggestions.some((tag) => tag.toLowerCase() === lower);

  return (
    <Flex column gap={8}>
      {tags.length > 0 && (
        <Flex gap={6} wrap>
          {tags.map((tag) => (
            <Removable key={tag}>
              <Link to={tagPath(tag)}>#{tag}</Link>
              <Tooltip content={t("Remove tag")}>
                <RemoveButton
                  aria-label={t("Remove tag {{ tag }}", { tag })}
                  onClick={() => handleRemove(tag)}
                >
                  <CloseIcon size={14} />
                </RemoveButton>
              </Tooltip>
            </Removable>
          ))}
        </Flex>
      )}
      <form onSubmit={handleSubmit}>
        <Input
          type="text"
          label={t("Tag")}
          labelHidden
          placeholder={t("Search or create a tag…")}
          value={query}
          onChange={handleQueryChange}
          onFocus={handleFocus}
          maxLength={DocumentValidation.maxTagLength}
          margin={0}
          flex
        />
      </form>
      {(suggestions.length > 0 || canCreate) && (
        <Flex column role="listbox" aria-label={t("Suggestions")}>
          {suggestions.map((tag) => (
            <Suggestion key={tag} role="option" onClick={() => handleAdd(tag)}>
              #{tag}
            </Suggestion>
          ))}
          {canCreate && (
            <Suggestion role="option" onClick={() => handleAdd(query)}>
              {t("Create")} <strong>#{normalizeTag(query)}</strong>
            </Suggestion>
          )}
        </Flex>
      )}
    </Flex>
  );
});

/** Shared, so that an empty query does not make a new array each render. */
const emptySuggestions: string[] = [];

const Chips = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
`;

const Chip = styled(Link)`
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 10px;
  background: ${s("backgroundSecondary")};
  color: ${s("textTertiary")};
  font-size: 12px;
  white-space: nowrap;

  &&:hover {
    color: ${s("textSecondary")};
    text-decoration: none;
  }
`;

const MoreChip = styled(NudeButton)`
  width: auto;
  height: 20px;
  padding: 0 6px;
  border-radius: 10px;
  background: ${s("backgroundSecondary")};
  color: ${s("textTertiary")};
  font-size: 12px;

  &:hover {
    color: ${s("textSecondary")};
  }
`;

const Tag = styled(Link)`
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border-radius: 12px;
  background: ${s("backgroundTertiary")};
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;

  &:hover {
    background: ${s("backgroundQuaternary")};
    color: ${s("text")};
  }
`;

const Removable = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 24px;
  padding: 0 2px 0 8px;
  border-radius: 12px;
  background: ${s("backgroundTertiary")};
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;

  a {
    color: inherit;
  }
`;

const RemoveButton = styled(NudeButton)`
  width: 18px;
  height: 18px;
  border-radius: 9px;
  color: ${s("textTertiary")};

  &:hover {
    color: ${s("text")};
    background: ${s("backgroundQuaternary")};
  }
`;

const Suggestion = styled(NudeButton)`
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border-radius: 4px;
  text-align: start;
  font-size: 14px;
  color: ${s("textSecondary")};

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;
