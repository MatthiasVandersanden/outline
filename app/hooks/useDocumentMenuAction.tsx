import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { CheckmarkIcon, CloseIcon, SearchIcon } from "outline-icons";
import { ActionSeparator, createAction, createRootMenuAction } from "~/actions";
import {
  restoreDocument,
  unsubscribeDocument,
  subscribeDocument,
  restoreDocumentToCollection,
  starDocument,
  unstarDocument,
  editDocument,
  shareDocument,
  createNewDocument,
  createNewDocumentInAlphabeticalCollection,
  importDocument,
  createTemplateFromDocument,
  duplicateDocument,
  publishDocument,
  unpublishDocument,
  archiveDocument,
  moveDocument,
  applyTemplateActionFactory,
  pinDocument,
  openDocumentComments,
  openDocumentHistory,
  openDocumentGraph,
  openDocumentInsights,
  openDocumentInDesktop,
  openDocumentInSplit,
  exportDocument,
  copyDocument,
  presentDocument,
  searchInDocument,
  deleteDocument,
  leaveDocument,
  permanentlyDeleteDocument,
  toggleDocumentStats,
  lockDocument,
  unlockDocument,
  setHomeDocument,
  unsetHomeDocument,
} from "~/actions/definitions/documents";
import { renameActionFactory } from "~/actions/definitions/common";
import {
  unverifyDocument,
  verifyDocument,
} from "~/actions/definitions/verification";
import { ActiveDocumentSection } from "~/actions/sections";
import useMobile from "./useMobile";
import type Template from "~/models/Template";
import type { SuggestionResolution } from "@shared/editor/lib/suggestions";
import { useTemplateMenuActions } from "./useTemplateMenuActions";

type Props = {
  /** Document ID for which the actions are generated */
  documentId: string;
  /** Whether the document is currently being viewed */
  isViewing?: boolean;
  /** Invoked when the "Find and replace" menu item is clicked */
  onFindAndReplace?: () => void;
  /** Invoked when the "Rename" menu item is clicked */
  onRename?: () => void;
  /** Invoked to accept or reject all suggestions, if the document has any */
  onResolveSuggestions?: (resolution: SuggestionResolution) => void;
  /** Callback when a template is selected to apply its content to the document */
  onSelectTemplate?: (template: Template) => void;
};

export function useDocumentMenuAction({
  documentId,
  isViewing = false,
  onFindAndReplace,
  onRename,
  onResolveSuggestions,
  onSelectTemplate,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useMobile();

  const templateMenuActions = useTemplateMenuActions({
    documentId,
    onSelectTemplate,
  });

  return useCallback(
    () =>
      createRootMenuAction([
        restoreDocument,
        restoreDocumentToCollection,
        starDocument,
        unstarDocument,
        subscribeDocument,
        unsubscribeDocument,
        createAction({
          name: `${t("Find and replace")}…`,
          section: ActiveDocumentSection,
          icon: <SearchIcon />,
          visible: !!onFindAndReplace && isMobile,
          perform: () => onFindAndReplace?.(),
        }),
        createAction({
          name: t("Accept all suggestions"),
          section: ActiveDocumentSection,
          icon: <CheckmarkIcon />,
          visible: !!onResolveSuggestions,
          perform: () => onResolveSuggestions?.("accept"),
        }),
        createAction({
          name: t("Reject all suggestions"),
          section: ActiveDocumentSection,
          icon: <CloseIcon />,
          visible: !!onResolveSuggestions,
          perform: () => onResolveSuggestions?.("reject"),
        }),
        ActionSeparator,
        editDocument,
        renameActionFactory({
          section: ActiveDocumentSection,
          modelId: documentId,
          onRename,
        }),
        shareDocument,
        createTemplateFromDocument,
        duplicateDocument,
        publishDocument,
        unpublishDocument,
        archiveDocument,
        moveDocument,
        applyTemplateActionFactory({ actions: templateMenuActions }),
        importDocument,
        createNewDocument,
        createNewDocumentInAlphabeticalCollection,
        pinDocument,
        lockDocument,
        unlockDocument,
        verifyDocument,
        unverifyDocument,
        setHomeDocument,
        unsetHomeDocument,
        ActionSeparator,
        openDocumentComments,
        openDocumentHistory,
        openDocumentGraph,
        openDocumentInsights,
        ...(isViewing ? [toggleDocumentStats] : []),
        openDocumentInSplit,
        openDocumentInDesktop,
        presentDocument,
        exportDocument,
        copyDocument,
        searchInDocument,
        ActionSeparator,
        deleteDocument,
        permanentlyDeleteDocument,
        leaveDocument,
      ]),
    [
      t,
      isMobile,
      isViewing,
      templateMenuActions,
      documentId,
      onFindAndReplace,
      onRename,
      onResolveSuggestions,
    ]
  );
}
