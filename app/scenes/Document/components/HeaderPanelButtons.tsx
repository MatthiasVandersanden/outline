import { observer } from "mobx-react";
import { CommentIcon, InfoIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import { useSplitView } from "~/components/SplitView/context";
import Tooltip from "~/components/Tooltip";
import useClickIntent from "~/hooks/useClickIntent";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import type { RightSidebarPanel } from "~/stores/UiStore";
import { DocumentComments, DocumentDetails } from "../hooks/useDocumentSidebar";
import { filledPropertyCount } from "./DocumentProperties";

interface Props {
  /** The document that the panel belongs to. */
  document: Document;
}

/**
 * Opens and closes a panel of the right sidebar, for the pane of the caller.
 *
 * @param panel the panel that the button controls.
 * @returns whether the panel is open, and the handler that toggles it.
 */
function usePanelToggle(panel: RightSidebarPanel) {
  const { ui } = useStores();
  const { pane } = useSplitView();
  const isOpen = ui.getRightSidebar(pane) === panel;
  const handleToggle = React.useCallback(() => {
    ui.setRightSidebar(ui.getRightSidebar(pane) === panel ? null : panel, pane);
  }, [ui, pane, panel]);

  return { isOpen, handleToggle };
}

/**
 * The header button that opens the comments of a document in the right
 * sidebar. It shows the number of unresolved comments.
 *
 * @param props the document.
 * @returns the button, or null if the user cannot comment.
 */
export const CommentsButton = observer(function CommentsButton_({
  document,
}: Props) {
  const { t } = useTranslation();
  const { comments } = useStores();
  const team = useCurrentTeam();
  const can = usePolicy(document);
  const { isOpen, handleToggle } = usePanelToggle("comments");
  const { ref, handleMouseEnter, handleMouseLeave } = useClickIntent(
    DocumentComments.preload,
    { predict: true }
  );

  if (!team.commentingEnabled || !can.comment) {
    return null;
  }

  const count = comments.unresolvedCommentsInDocumentCount(document.id);

  return (
    <Tooltip
      content={
        count
          ? t("Comments ({{ number }} open)", { number: count })
          : t("Comments")
      }
      side="bottom"
    >
      <PanelButton
        ref={ref}
        aria-label={t("Comments")}
        aria-expanded={isOpen}
        onClick={handleToggle}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        icon={<CommentIcon />}
        borderOnHover
        neutral
      >
        {count ? <Count>{count}</Count> : null}
      </PanelButton>
    </Tooltip>
  );
});

/**
 * The header button that opens the details of a document in the right
 * sidebar: its properties, its tags and the facts about it. It shows the
 * number of properties that have a value, so that they are not overlooked.
 *
 * @param props the document.
 * @returns the button.
 */
export const DetailsButton = observer(function DetailsButton_({
  document,
}: Props) {
  const { t } = useTranslation();
  const { collections } = useStores();
  const { isOpen, handleToggle } = usePanelToggle("details");
  const { ref, handleMouseEnter, handleMouseLeave } = useClickIntent(
    DocumentDetails.preload,
    { predict: true }
  );
  const collection = document.collectionId
    ? collections.get(document.collectionId)
    : undefined;
  const count = collection
    ? filledPropertyCount(document, collection.propertyDefinitions)
    : 0;

  return (
    <Tooltip
      content={
        count
          ? t("Details ({{ number }} properties filled in)", { number: count })
          : t("Details")
      }
      side="bottom"
    >
      <PanelButton
        ref={ref}
        aria-label={t("Details")}
        aria-expanded={isOpen}
        onClick={handleToggle}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        icon={<InfoIcon />}
        borderOnHover
        neutral
      >
        {count ? <Count>{count}</Count> : null}
      </PanelButton>
    </Tooltip>
  );
});

const PanelButton = styled(Button)`
  border-radius: 4px;

  &&:hover:not(:disabled),
  &&[aria-expanded="true"] {
    background: ${s("buttonNeutralHoverBackground")};
    box-shadow: none;
    transition: none;
  }
`;

const Count = styled.span`
  color: ${s("textTertiary")};
  font-size: 13px;
  font-variant-numeric: tabular-nums;
`;
