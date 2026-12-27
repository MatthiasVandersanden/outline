import type { ReactionSummary } from "@shared/types";
import { ValidationError } from "@server/errors";
import { Document, Event } from "@server/models";
import type { Context } from "@server/types";

/** The most different emoji that a document can have as reactions. */
const maxReactions = 50;

type Props = {
  /** The document to react to */
  document: Document;
  /** The emoji, or the id of a custom emoji */
  emoji: string;
  /** Whether the reaction is added, otherwise it is removed */
  add: boolean;
};

/**
 * This command adds or removes the reaction of the current user on a document.
 * The reactions are stored on the document, grouped by emoji.
 *
 * @param ctx The request context, with a transaction.
 * @param props The document, the emoji, and whether to add or remove it.
 * @returns the reactions of the document after the change.
 * @throws ValidationError if the document has too many different reactions.
 */
export default async function documentReactor(
  ctx: Context,
  { document, emoji, add }: Props
): Promise<ReactionSummary[]> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  // Reactions from several users must not overwrite each other, so the row is
  // locked and the reactions are read again before they are changed.
  const locked = await Document.unscoped().findOne({
    attributes: ["id", "reactions"],
    where: { id: document.id },
    transaction,
    lock: transaction?.LOCK.NO_KEY_UPDATE,
    rejectOnEmpty: true,
  });

  const previous = locked.reactions ?? [];
  const existing = previous.find((reaction) => reaction.emoji === emoji);
  const hasReacted = !!existing?.userIds.includes(user.id);

  if (add === hasReacted) {
    return previous;
  }

  let reactions: ReactionSummary[];
  if (add) {
    if (!existing && previous.length >= maxReactions) {
      throw ValidationError("The document has too many different reactions");
    }
    reactions = existing
      ? previous.map((reaction) =>
          reaction === existing
            ? { emoji, userIds: [...reaction.userIds, user.id] }
            : reaction
        )
      : [...previous, { emoji, userIds: [user.id] }];
  } else {
    reactions = previous
      .map((reaction) =>
        reaction === existing
          ? {
              emoji,
              userIds: reaction.userIds.filter((id) => id !== user.id),
            }
          : reaction
      )
      .filter((reaction) => reaction.userIds.length > 0);
  }

  // A reaction is not an edit: the update skips the hooks that add a revision
  // and a collaborator, and keeps the time of the last edit.
  await Document.unscoped().update(
    { reactions: reactions.length ? reactions : null },
    {
      where: { id: document.id },
      transaction,
      hooks: false,
      silent: true,
    }
  );

  await Event.createFromContext(ctx, {
    name: add ? "documents.add_reaction" : "documents.remove_reaction",
    documentId: document.id,
    collectionId: document.collectionId,
    data: { emoji },
  });

  return reactions;
}
