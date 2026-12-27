import { observer } from "mobx-react";
import { HashtagIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import Empty from "~/components/Empty";
import Heading from "~/components/Heading";
import InputSearchPage from "~/components/InputSearchPage";
import PaginatedDocumentList from "~/components/PaginatedDocumentList";
import Scene from "~/components/Scene";
import Subheading from "~/components/Subheading";
import useStores from "~/hooks/useStores";
import { decodeURIComponentSafe } from "~/utils/urls";

/**
 * Lists the documents that have a tag.
 *
 * @returns the scene.
 */
function Tag() {
  const { t } = useTranslation();
  const { documents } = useStores();
  const params = useParams<{ tag: string }>();
  const tag = decodeURIComponentSafe(params.tag);
  const options = useMemo(() => ({ tag }), [tag]);

  return (
    <Scene
      icon={<HashtagIcon />}
      title={tag}
      left={<InputSearchPage source="tag" label={t("Search documents")} />}
    >
      <Heading>{tag}</Heading>
      <Subheading sticky>{t("Documents")}</Subheading>
      <PaginatedDocumentList
        key={tag}
        empty={<Empty>{t("No documents have this tag.")}</Empty>}
        fetch={documents.fetchRecentlyUpdated}
        documents={documents.tagged(tag)}
        options={options}
        showParentDocuments
        showCollection
      />
    </Scene>
  );
}

export default observer(Tag);
