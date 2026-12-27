import type { LocationDescriptor } from "history";
import { observer } from "mobx-react";
import { PadlockIcon } from "outline-icons";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useHistory } from "react-router-dom";
import styled from "styled-components";
import type Document from "~/models/Document";
import type Revision from "~/models/Revision";
import type Template from "~/models/Template";
import { unlockDocument } from "~/actions/definitions/documents";
import DocumentMeta from "~/components/DocumentMeta";
import {
  MetaButton,
  Separator,
  headerMetaStyles,
} from "~/components/HeaderMeta";
import Tooltip from "~/components/Tooltip";
import usePolicy from "~/hooks/usePolicy";
import { DocumentHistory } from "../hooks/useDocumentSidebar";
import { DocumentTagChips } from "./DocumentTags";
import { DocumentVerification } from "./DocumentVerification";

type Props = {
  /* The document to display meta data for */
  document: Document | Template;
  revision?: Revision;
  to?: LocationDescriptor;
  rtl?: boolean;
};

/**
 * The quiet line beneath the title of a document: who updated it and when,
 * whether it is verified or locked, and its tags. Comments and properties
 * have their own buttons in the header.
 */
function TitleDocumentMeta({ to, document, revision, rtl, ...rest }: Props) {
  const { t } = useTranslation();
  const history = useHistory();
  const can = usePolicy(document);

  const handleClickMeta = useCallback(() => {
    if (to) {
      history.replace(to);
    }
  }, [history, to]);

  return (
    <Meta
      document={document as Document}
      revision={revision}
      onClick={to ? handleClickMeta : undefined}
      onClickIntent={to ? DocumentHistory.preload : undefined}
      ownerIds={"allOwnerIds" in document ? document.allOwnerIds : undefined}
      $rtl={rtl}
      {...rest}
    >
      {"verificationState" in document && (
        <DocumentVerification document={document} />
      )}
      {"isLocked" in document && document.isLocked && (
        <>
          <Separator />
          {can.update ? (
            <Tooltip content={t("Unlock page")}>
              <MetaButton action={unlockDocument} aria-label={t("Locked")}>
                <PadlockIcon size={18} />
              </MetaButton>
            </Tooltip>
          ) : (
            <Tooltip content={t("Locked")}>
              <LockedLabel role="img" aria-label={t("Locked")}>
                <PadlockIcon size={18} />
              </LockedLabel>
            </Tooltip>
          )}
        </>
      )}
      {"tags" in document && document.tags.length > 0 && (
        <>
          <Separator />
          <DocumentTagChips document={document} />
        </>
      )}
    </Meta>
  );
}

const LockedLabel = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
`;

export const Meta = styled(DocumentMeta)<{ $rtl?: boolean }>`
  ${headerMetaStyles}
`;

export default observer(TitleDocumentMeta);
