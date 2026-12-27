import { observer } from "mobx-react";
import { CloseIcon, PlusIcon } from "outline-icons";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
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

/**
 * The tags of a document, shown beneath its title. Each tag links to the list
 * of documents with that tag. A user that can update the document can add and
 * remove tags.
 *
 * @param props the document, and whether its tags can be changed.
 * @returns the tags, or null if there are none and they cannot be changed.
 */
export const DocumentTags = observer(function DocumentTags_({
  document,
  canUpdate,
}: Props) {
  const { t } = useTranslation();
  const { documents } = useStores();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [known, setKnown] = React.useState<string[]>([]);
  const { tags } = document;

  const handleOpenChange = React.useCallback(
    (value: boolean) => {
      setOpen(value);
      setQuery("");
      if (!value) {
        return;
      }
      documents
        .fetchTags()
        .then((result) => setKnown(result.map((tag) => tag.name)))
        .catch(() => undefined);
    },
    [documents]
  );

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

  if (!tags.length && !canUpdate) {
    return null;
  }

  const lower = normalizeTag(query).toLowerCase();
  const used = new Set(tags.map((tag) => tag.toLowerCase()));
  const suggestions = known
    .filter(
      (tag) => !used.has(tag.toLowerCase()) && tag.toLowerCase().includes(lower)
    )
    .slice(0, maxSuggestions);
  const canCreate =
    !!lower &&
    !used.has(lower) &&
    !suggestions.some((tag) => tag.toLowerCase() === lower);

  return (
    <Flex align="center" gap={6} wrap data-document-tags>
      {tags.map((tag) => (
        <Tag key={tag} to={tagPath(tag)}>
          #{tag}
        </Tag>
      ))}
      {canUpdate && (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <Tooltip content={t("Edit tags")}>
            <PopoverTrigger>
              <AddButton $empty={!tags.length} aria-label={t("Edit tags")}>
                <PlusIcon size={18} />
                {!tags.length && t("Add tag")}
              </AddButton>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent
            aria-label={t("Tags")}
            width={260}
            side="bottom"
            align="start"
          >
            <Flex column gap={8}>
              {tags.length > 0 && (
                <Flex gap={6} wrap>
                  {tags.map((tag) => (
                    <Removable key={tag}>
                      #{tag}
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
                  maxLength={DocumentValidation.maxTagLength}
                  margin={0}
                  autoFocus
                  flex
                />
              </form>
              {(suggestions.length > 0 || canCreate) && (
                <Flex column role="listbox" aria-label={t("Suggestions")}>
                  {suggestions.map((tag) => (
                    <Suggestion
                      key={tag}
                      role="option"
                      onClick={() => handleAdd(tag)}
                    >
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
              {!suggestions.length && !canCreate && !tags.length && (
                <Text type="tertiary" size="small">
                  {t("Type a name and press Enter to create a tag.")}
                </Text>
              )}
            </Flex>
          </PopoverContent>
        </Popover>
      )}
    </Flex>
  );
});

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

const AddButton = styled(NudeButton)<{ $empty: boolean }>`
  display: inline-flex;
  align-items: center;
  width: auto;
  height: 24px;
  padding: ${(props) => (props.$empty ? "0 8px 0 2px" : "0 3px")};
  border-radius: 12px;
  color: ${s("textTertiary")};
  font-size: 13px;
  opacity: 0.7;

  &:hover,
  &[aria-expanded="true"] {
    opacity: 1;
    color: ${s("textSecondary")};
    background: ${s("backgroundTertiary")};
  }

  @media print {
    display: none;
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
