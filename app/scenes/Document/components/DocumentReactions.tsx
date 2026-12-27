import { compact } from "es-toolkit/compat";
import { observer } from "mobx-react";
import * as React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import type Document from "~/models/Document";
import Flex from "~/components/Flex";
import Reaction from "~/components/Reactions/Reaction";
import ReactionPicker from "~/components/Reactions/ReactionPicker";
import useCurrentUser from "~/hooks/useCurrentUser";
import useStores from "~/hooks/useStores";

/** The most users that are loaded to name them in the reaction tooltips. */
const maxLoadedUsers = 25;

interface Props {
  /** The document to show the reactions of. */
  document: Document;
}

/**
 * The reactions to a document, shown beneath its title. Every user that can
 * read the document can add and remove their own reactions.
 *
 * @param props the document.
 * @returns the list of reactions with a picker to add one.
 */
export const DocumentReactions = observer(function DocumentReactions_({
  document,
}: Props) {
  const { t } = useTranslation();
  const { users } = useStores();
  const user = useCurrentUser();
  const { reactions } = document;
  const hasReactions = reactions.length > 0;

  // The tooltips name the users that reacted, which may not be loaded yet.
  const missingUserIds = compact(
    reactions.flatMap((reaction) =>
      reaction.userIds.filter((id) => !users.get(id))
    )
  )
    .slice(0, maxLoadedUsers)
    .join(",");

  React.useEffect(() => {
    if (!missingUserIds) {
      return;
    }
    for (const id of new Set(missingUserIds.split(","))) {
      void users.fetch(id).catch(() => undefined);
    }
  }, [users, missingUserIds]);

  const handleAdd = React.useCallback(
    async (emoji: string) => {
      try {
        await document.addReaction(emoji, user);
      } catch {
        toast.error(t("The reaction could not be saved."));
      }
    },
    [document, user, t]
  );

  const handleRemove = React.useCallback(
    async (emoji: string) => {
      try {
        await document.removeReaction(emoji, user);
      } catch {
        toast.error(t("The reaction could not be saved."));
      }
    },
    [document, user, t]
  );

  return (
    <List
      align="center"
      gap={6}
      wrap
      $empty={!hasReactions}
      data-document-reactions
    >
      {reactions.map((reaction) => (
        <Reaction
          key={reaction.emoji}
          reaction={reaction}
          reactedUsers={compact(reaction.userIds.map((id) => users.get(id)))}
          disabled={false}
          onAddReaction={handleAdd}
          onRemoveReaction={handleRemove}
        />
      ))}
      <Picker onSelect={handleAdd} size={28} />
    </List>
  );
});

const Picker = styled(ReactionPicker)`
  border-radius: 12px;
  opacity: 0.6;

  &:hover,
  &[aria-expanded="true"] {
    opacity: 1;
  }
`;

const List = styled(Flex)<{ $empty: boolean }>`
  min-height: 28px;

  // Without reactions the picker is faint until the pointer is near.
  ${Picker} {
    ${(props) => props.$empty && "opacity: 0.35;"}
  }

  &:hover ${Picker}, ${Picker}:focus-visible, ${Picker}[aria-expanded="true"] {
    opacity: 1;
  }

  @media print {
    display: none;
  }
`;
