import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import NudeButton from "~/components/NudeButton";
import useStores from "~/hooks/useStores";

/** The most results shown. */
const maxResults = 8;

interface Props {
  /** The id of the search field. */
  id: string;
  /** What the chosen document is for. */
  label: string;
  /** An icon shown before the label. */
  icon?: React.ReactNode;
  /** The id of a document that cannot be chosen. */
  exclude?: string;
  /** Called with the id of the chosen document. */
  onSelect: (documentId: string) => void;
}

/**
 * A search field that chooses a document: the recently updated documents, or
 * the documents whose title matches what was typed.
 *
 * @param props the label and the handler for the chosen document.
 * @returns the picker.
 */
export const DocumentPicker = observer(function DocumentPicker_({
  id,
  label,
  icon,
  exclude,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const { documents } = useStores();
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<string[]>([]);

  React.useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const found = await documents.searchTitles({ query: text });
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
  }, [documents, query]);

  const candidates = (
    query.trim() ? results : documents.recentlyUpdated.map((item) => item.id)
  )
    .filter((id) => id !== exclude)
    .slice(0, maxResults);

  return (
    <Picker>
      <PickerLabel htmlFor={id}>
        {icon}
        {label}
      </PickerLabel>
      <PickerInput
        id={id}
        type="text"
        value={query}
        placeholder={`${t("Search documents")}…`}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <div role="listbox" aria-label={t("Documents")}>
        {candidates.map((id) => {
          const document = documents.get(id);

          return document ? (
            <Result
              key={id}
              role="option"
              aria-selected={false}
              onClick={() => onSelect(id)}
            >
              {document.displayTitle}
            </Result>
          ) : null;
        })}
        {!!query.trim() && !candidates.length && (
          <Message>{t("No documents found")}</Message>
        )}
      </div>
    </Picker>
  );
});

const Message = styled.div`
  padding: 4px 0;
  color: ${s("textTertiary")};
  font-size: 14px;
`;

const Picker = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
`;

const PickerLabel = styled.label`
  display: flex;
  align-items: center;
  gap: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;
  font-weight: 500;
`;

const PickerInput = styled.input`
  height: 32px;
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

const Result = styled(NudeButton)`
  display: block;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;
