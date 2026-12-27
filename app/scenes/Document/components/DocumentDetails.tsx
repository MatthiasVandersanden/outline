import { format as formatDate } from "date-fns";
import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useRouteMatch } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import { dateLocale } from "@shared/utils/date";
import type Document from "~/models/Document";
import { VerificationState } from "~/models/Document";
import { useSplitView } from "~/components/SplitView/context";
import useKeyDown from "~/hooks/useKeyDown";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import { DocumentProperties } from "./DocumentProperties";
import { DocumentTagsEditor } from "./DocumentTags";
import SidebarLayout from "./SidebarLayout";

interface FactsProps {
  /** The document to describe. */
  document: Document;
}

/** Who made and changed a document, and whether it is verified and locked. */
const Facts = observer(function Facts_({ document }: FactsProps) {
  const { t } = useTranslation();
  const locale = dateLocale(useUserLocale());
  const date = (value: string) =>
    formatDate(new Date(value), "PPp", { locale });
  const verification = {
    [VerificationState.None]: t("Not verified"),
    [VerificationState.Expired]: t("Verification expired"),
    [VerificationState.Verified]: document.verifiedBy
      ? t("Verified by {{ name }}", { name: document.verifiedBy.name })
      : t("Verified"),
  }[document.verificationState];

  return (
    <FactList>
      <dt>{t("Created")}</dt>
      <dd>
        {date(document.createdAt)}
        {document.createdBy && <Person>{document.createdBy.name}</Person>}
      </dd>
      <dt>{t("Last edited")}</dt>
      <dd>
        {date(document.updatedAt)}
        {document.updatedBy && <Person>{document.updatedBy.name}</Person>}
      </dd>
      <dt>{t("Verification")}</dt>
      <dd>{verification}</dd>
      <dt>{t("Editing")}</dt>
      <dd>{document.isLocked ? t("Locked") : t("Not locked")}</dd>
    </FactList>
  );
});

/**
 * The details panel of a document, in the right sidebar: its properties, its
 * tags, and the facts about who made and changed it. It keeps these out of
 * the page itself, so that the page shows only its content.
 *
 * @returns the panel, or null while the document is not loaded.
 */
function DocumentDetails() {
  const { t } = useTranslation();
  const { ui, documents } = useStores();
  const { pane } = useSplitView();
  const match = useRouteMatch<{ documentSlug: string }>();
  const document = documents.get(match.params.documentSlug);
  const can = usePolicy(document);

  const handleClose = React.useCallback(() => {
    if (ui.getRightSidebar(pane) === "details") {
      ui.setRightSidebar(null, pane);
    }
  }, [ui, pane]);

  // Escape first closes an open picker of a property, and only then the panel.
  useKeyDown("Escape", () => {
    if (window.document.querySelector("[data-radix-popper-content-wrapper]")) {
      return;
    }
    handleClose();
  });

  if (!document) {
    return null;
  }

  const canUpdate = can.update && document.isActive;

  return (
    <SidebarLayout title={t("Details")} onClose={handleClose}>
      <Content>
        <Section aria-label={t("Properties")}>
          <Heading>{t("Properties")}</Heading>
          <DocumentProperties
            document={document}
            canUpdate={canUpdate && !document.isLocked}
          />
        </Section>
        <Section aria-label={t("Tags")}>
          <Heading>{t("Tags")}</Heading>
          <DocumentTagsEditor document={document} canUpdate={canUpdate} />
        </Section>
        <Section aria-label={t("About this document")}>
          <Heading>{t("About this document")}</Heading>
          <Facts document={document} />
        </Section>
      </Content>
    </SidebarLayout>
  );
}

const Content = styled.div`
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 12px 16px 24px;
`;

const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`;

const Heading = styled.h3`
  margin: 0;
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
`;

const FactList = styled.dl`
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 6px 4px;
  margin: 0;
  font-size: 14px;

  dt {
    color: ${s("textTertiary")};
  }

  dd {
    margin: 0;
    color: ${s("textSecondary")};
  }
`;

const Person = styled.span`
  display: block;
  color: ${s("textTertiary")};
`;

export default observer(DocumentDetails);
