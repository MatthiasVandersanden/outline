import type { Node as ProsemirrorNode } from "prosemirror-model";
import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Heading } from "../../utils/ProsemirrorHelper";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";

type Props = ComponentProps & {
  /** Subscribes to changes of the headings in the document. */
  subscribe: (listener: () => void) => () => void;
  /** Returns the headings of a document. */
  getHeadings: (doc: ProsemirrorNode) => Heading[];
};

/**
 * Renders the headings of the document as a list of links.
 *
 * @param props the node view props.
 * @returns the table of contents.
 */
export default function TableOfContents({
  view,
  isSelected,
  subscribe,
  getHeadings,
}: Props) {
  const { t } = useTranslation();
  const getSnapshot = React.useCallback(
    () => getHeadings(view.state.doc),
    [getHeadings, view]
  );
  const headings = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot
  );
  const minLevel = headings.reduce(
    (memo, heading) => Math.min(memo, heading.level),
    Infinity
  );

  const handleClick = React.useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => {
      const id = event.currentTarget.dataset.id;
      const target = id ? view.dom.ownerDocument.getElementById(id) : undefined;
      if (!id || !target) {
        return;
      }

      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(window.history.state, "", `#${id}`);
    },
    [view]
  );

  return (
    <nav
      className={
        isSelected
          ? `${EditorStyleHelper.tableOfContents} ProseMirror-selectednode`
          : EditorStyleHelper.tableOfContents
      }
      contentEditable={false}
      aria-label={t("Table of contents")}
    >
      {headings.length === 0 ? (
        <p className="empty">
          {t("Headings you add to the document will appear here")}
        </p>
      ) : (
        <ol>
          {headings.map((heading) => (
            <li
              key={heading.id}
              style={{ paddingInlineStart: (heading.level - minLevel) * 20 }}
            >
              <a
                href={`#${heading.id}`}
                data-id={heading.id}
                onClick={handleClick}
              >
                {heading.title || t("Untitled")}
              </a>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}
