import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import Time from "~/components/Time";
import { Groups } from "./Groups";
import {
  CardTitle,
  EmptyState,
  ListValue,
  NewRowButton,
  RowSummary,
  newRowProps,
  rowEnter,
} from "./Layouts";
import type { LayoutProps, Row } from "./types";

/** The most characters of the text of a document shown in the feed. */
const excerptLength = 320;

interface EntryProps {
  /** The row. */
  row: Row;
  /** The layout of the feed. */
  layout: LayoutProps;
}

/** One document in the feed: who, when, the title and how the text starts. */
const FeedEntry = observer(function FeedEntry_({ row, layout }: EntryProps) {
  const { t } = useTranslation();
  const { document } = row;
  const excerpt = React.useMemo(
    () => ProsemirrorDataHelper.getExcerpt(document.data, excerptLength),
    [document.data]
  );

  return (
    <Entry {...newRowProps(layout, row)}>
      <Meta>
        {document.updatedBy?.name ?? t("Unknown user")}
        {" · "}
        <Time dateTime={document.updatedAt} addSuffix />
      </Meta>
      <CardTitle to={document.path}>{row.title}</CardTitle>
      {excerpt && <Excerpt>{excerpt}</Excerpt>}
      <Values>
        <RowSummary row={row} layout={layout} />
      </Values>
    </Entry>
  );
});

/**
 * Shows the rows as a feed: each document with who changed it last, its
 * title, the start of its text and a few properties, one under the other.
 *
 * @param props the rows, the columns and the handlers.
 * @returns the feed.
 */
export const FeedLayout = observer(function FeedLayout_(props: LayoutProps) {
  const { t } = useTranslation();
  const { canCreate, onCreate } = props;

  return (
    <Groups layout={props}>
      {(rows, defaults) => (
        <Feed>
          {rows.map((row) => (
            <FeedEntry key={row.id} row={row} layout={props} />
          ))}
          {!rows.length && <EmptyState />}
          {canCreate && (
            <NewRowButton onClick={() => onCreate({ values: defaults })}>
              <PlusIcon size={18} />
              {t("New")}
            </NewRowButton>
          )}
        </Feed>
      )}
    </Groups>
  );
});

const Feed = styled.div`
  display: flex;
  flex-direction: column;
  max-width: 640px;
`;

const Entry = styled.article`
  ${rowEnter}
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 0;
  border-bottom: 1px solid ${s("divider")};
  font-size: 14px;

  ${CardTitle} {
    padding: 0;
    font-size: 16px;
  }
`;

const Meta = styled.div`
  color: ${s("textTertiary")};
  font-size: 12px;
`;

const Excerpt = styled.p`
  margin: 2px 0 0;
  color: ${s("textSecondary")};
  line-height: 1.5;
  white-space: normal;
`;

const Values = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 4px;

  ${ListValue} {
    padding: 0;
  }

  &:empty {
    display: none;
  }
`;
