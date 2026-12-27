import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import Icon from "../../components/Icon";
import env from "../../env";
import useShare from "../../hooks/useShare";
import useStores from "../../hooks/useStores";
import type { NavigationNode } from "../../types";
import { sharedModelPath } from "../../utils/routeHelpers";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";

type Props = ComponentProps & {
  /** The id of the document that the editor displays, if any. */
  documentId?: string;
};

interface Crumb {
  /** The id of the collection or document. */
  id: string;
  /** The name of the collection or the title of the document. */
  title: string;
  /** The path to link to. */
  url: string;
  /** The icon of the collection or document, if any. */
  icon?: string | null;
  /** The color of the icon, if any. */
  color?: string | null;
}

/**
 * Renders the collection and parent documents of the current document.
 *
 * @param props the node view props.
 * @returns the breadcrumbs.
 */
function Breadcrumbs({ documentId, isSelected }: Props) {
  const { t } = useTranslation();
  const stores = useStores();
  const { shareId } = useShare();
  const document = documentId ? stores?.documents?.get(documentId) : undefined;
  const collection = document?.collectionId
    ? stores?.collections?.get(document.collectionId)
    : undefined;

  const crumbs: Crumb[] = [];

  if (collection && !shareId) {
    crumbs.push({
      id: collection.id,
      title: collection.name,
      url: collection.path,
      icon: collection.icon,
      color: collection.color,
    });
  }

  const path: NavigationNode[] = document?.pathTo ?? [];
  path.forEach((node) => {
    crumbs.push({
      id: node.id,
      title: node.title || t("Untitled"),
      url: shareId
        ? sharedModelPath(shareId, node.url, env.ROOT_SHARE_ID)
        : node.url,
      icon: node.icon,
      color: node.color,
    });
  });

  return (
    <nav
      className={
        isSelected
          ? `${EditorStyleHelper.breadcrumbs} ProseMirror-selectednode`
          : EditorStyleHelper.breadcrumbs
      }
      contentEditable={false}
      aria-label={t("Breadcrumbs")}
    >
      {crumbs.length === 0 ? (
        <span className="empty">
          {t("The location of this document will appear here")}
        </span>
      ) : (
        <ol>
          {crumbs.map((crumb, index) => (
            <li key={crumb.id}>
              {index === crumbs.length - 1 ? (
                <span aria-current="page">
                  <CrumbLabel crumb={crumb} />
                </span>
              ) : (
                <Link to={crumb.url}>
                  <CrumbLabel crumb={crumb} />
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}

function CrumbLabel({ crumb }: { crumb: Crumb }) {
  return (
    <>
      {crumb.icon ? (
        <Icon
          value={crumb.icon}
          color={crumb.color ?? undefined}
          initial={crumb.title.charAt(0)}
          size={18}
        />
      ) : null}
      {crumb.title}
    </>
  );
}

export default observer(Breadcrumbs);
