import { observer } from "mobx-react";
import { EditIcon, SubscribeIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import CodeWordBreak from "@shared/editor/extensions/CodeWordBreak";
import type { AnyExtensionClass } from "@shared/editor/lib/types";
import { richExtensions } from "@shared/editor/nodes";
import { syncedDocumentId } from "@shared/editor/nodes/SyncedBlock";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import type { ComponentProps } from "@shared/editor/types";
import { s } from "@shared/styles";
import Editor from "~/components/Editor";
import NudeButton from "~/components/NudeButton";
import { withUIExtensions } from "~/editor/extensions";
import useStores from "~/hooks/useStores";

/** The most results shown when choosing the source document. */
const maxResults = 8;

/** How deep synced blocks may show synced blocks of their own. */
const maxDepth = 3;

const editorStyle = { padding: 0, margin: 0 };

/** The ids of the documents that are being shown around a synced block. */
const AncestorsContext = React.createContext<readonly string[]>([]);

let extensions: AnyExtensionClass[] | undefined;

// The extensions import this component, so the list is made on first use.
const getExtensions = () =>
  (extensions ??= [CodeWordBreak, ...withUIExtensions(richExtensions)]);

type Props = ComponentProps & {
  /** The id of the document that the editor displays, if any. */
  documentId?: string;
};

/**
 * A synced block: the content of another document, shown in place and kept
 * up to date. Without a source it offers a search to choose one.
 *
 * @param props the node view props and the id of the current document.
 * @returns the synced block.
 */
export const SyncedBlock = observer(function SyncedBlock_({
  node,
  view,
  getPos,
  isEditable,
  isSelected,
  documentId,
}: Props) {
  const { t } = useTranslation();
  const { documents } = useStores();
  const inherited = React.useContext(AncestorsContext);
  const sourceId = syncedDocumentId(node.attrs.documentId);
  const source = sourceId ? documents.get(sourceId) : undefined;
  const [failed, setFailed] = React.useState(false);

  const ancestors = React.useMemo(
    () => (documentId ? [...inherited, documentId] : inherited),
    [inherited, documentId]
  );
  const isCycle = !!sourceId && ancestors.includes(sourceId);
  const isTooDeep = ancestors.length > maxDepth;

  React.useEffect(() => {
    if (!sourceId || isCycle || isTooDeep) {
      return;
    }
    setFailed(false);
    documents.fetch(sourceId).catch(() => setFailed(true));
  }, [documents, sourceId, isCycle, isTooDeep]);

  const handleSelect = (id: string) => {
    const pos = getPos();
    if (pos === undefined) {
      return;
    }
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { documentId: id })
    );
  };

  const className = isSelected
    ? `${EditorStyleHelper.syncedBlock} ProseMirror-selectednode`
    : EditorStyleHelper.syncedBlock;

  if (!sourceId) {
    return (
      <Wrapper className={className} contentEditable={false} data-interactive>
        {isEditable ? (
          <SourcePicker exclude={documentId} onSelect={handleSelect} />
        ) : (
          <Message>{t("This synced block has no source yet.")}</Message>
        )}
      </Wrapper>
    );
  }

  const message = isCycle
    ? t("A synced block cannot show the document that it is in.")
    : isTooDeep
      ? t("Synced blocks are nested too deep to show.")
      : failed || (source && !source.isActive)
        ? t("The synced document was deleted, or you do not have access to it.")
        : !source?.data
          ? `${t("Loading")}…`
          : undefined;

  return (
    <Wrapper className={className} contentEditable={false} data-interactive>
      <Header>
        <SubscribeIcon size={16} />
        <span>
          {t("Synced from")}{" "}
          {source ? (
            <Link to={source.path}>{source.displayTitle}</Link>
          ) : (
            t("another document")
          )}
        </span>
        {source && !message && (
          <EditLink to={source.path}>
            <EditIcon size={16} />
            {t("Edit original")}
          </EditLink>
        )}
      </Header>
      {message ? (
        <Message>{message}</Message>
      ) : (
        source?.data && (
          <AncestorsContext.Provider value={ancestors}>
            <React.Suspense fallback={null}>
              <Editor
                key={source.id}
                id={source.id}
                value={source.data}
                defaultValue={source.data}
                extensions={getExtensions()}
                editorStyle={editorStyle}
                readOnly
              />
            </React.Suspense>
          </AncestorsContext.Provider>
        )
      )}
    </Wrapper>
  );
});

interface PickerProps {
  /** The id of a document that cannot be chosen. */
  exclude?: string;
  /** Called with the id of the chosen document. */
  onSelect: (documentId: string) => void;
}

/** A search field that chooses the source document of a synced block. */
const SourcePicker = observer(function SourcePicker_({
  exclude,
  onSelect,
}: PickerProps) {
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
      <PickerLabel htmlFor="synced-block-source">
        <SubscribeIcon size={16} />
        {t("Choose the document to keep in sync here")}
      </PickerLabel>
      <PickerInput
        id="synced-block-source"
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

const Wrapper = styled.div`
  position: relative;
  margin: 0.75em 0;
  padding: 6px 12px 8px;
  border: 1px solid ${s("divider")};
  border-inline-start: 3px solid ${s("accent")};
  border-radius: 4px;
  cursor: default;

  &.ProseMirror-selectednode {
    outline: 2px solid ${s("selected")};
  }
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 500;
  user-select: none;

  span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  a {
    color: ${s("textSecondary")};
  }

  a:hover {
    text-decoration: underline;
  }

  @media print {
    display: none;
  }
`;

const EditLink = styled(Link)`
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
`;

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
