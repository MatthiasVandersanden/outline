import { observer } from "mobx-react";
import { Suspense, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import CodeWordBreak from "@shared/editor/extensions/CodeWordBreak";
import { richExtensions } from "@shared/editor/nodes";
import { s } from "@shared/styles";
import { TeamPreference } from "@shared/types";
import Editor from "~/components/Editor";
import Text from "~/components/Text";
import { withUIExtensions } from "~/editor/extensions";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useStores from "~/hooks/useStores";

const extensions = [CodeWordBreak, ...withUIExtensions(richExtensions)];

/**
 * The document that the workspace shows at the top of the home screen. It is
 * rendered read-only, and only for users that can read the document.
 *
 * @returns the document, or null if none is set or it cannot be read.
 */
export const HomeDocument = observer(function HomeDocument_() {
  const { t } = useTranslation();
  const { documents } = useStores();
  const team = useCurrentTeam();
  const documentId = team.getPreference(TeamPreference.HomeDocumentId) || null;
  const document = documentId ? documents.get(documentId) : undefined;

  useEffect(() => {
    if (!documentId) {
      return;
    }

    // A user without access to the document sees the home screen without it.
    documents.fetch(documentId).catch(() => undefined);
  }, [documents, documentId]);

  const style = useMemo(() => ({ padding: 0, margin: 0 }), []);

  if (!document || !document.isActive || !document.data) {
    return null;
  }

  return (
    <Wrapper aria-label={document.displayTitle} data-home-document>
      <Suspense fallback={null}>
        <Editor
          key={document.id}
          value={document.data}
          defaultValue={document.data}
          extensions={extensions}
          editorStyle={style}
          readOnly
        />
      </Suspense>
      <Source type="tertiary" size="small">
        <Link to={document.path}>{t("Open this page")}</Link>
      </Source>
    </Wrapper>
  );
});

const Wrapper = styled.section`
  margin: 0 0 32px;
  padding-bottom: 16px;
  border-bottom: 1px solid ${s("divider")};
`;

const Source = styled(Text)`
  display: block;
  margin-top: 12px;

  a {
    color: inherit;
  }

  a:hover {
    text-decoration: underline;
  }
`;
