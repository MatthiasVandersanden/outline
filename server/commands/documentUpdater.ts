import { difference } from "es-toolkit";
import type { DocumentPreferences, TextEditMode } from "@shared/types";
import { DocumentConflictError, ValidationError } from "@server/errors";
import AuthenticationExtension from "@server/collaboration/AuthenticationExtension";
import Logger from "@server/logging/Logger";
import { Collection, Document } from "@server/models";
import { afterCommit } from "@server/storage/transaction";
import { toError } from "@shared/utils/error";
import { normalizePropertyValue } from "@shared/utils/properties";
import { normalizeTags } from "@shared/utils/tags";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { TextHelper } from "@server/models/helpers/TextHelper";
import type { Context } from "@server/types";
import documentRelationsSyncer, {
  lockRelatedDocuments,
  relationCandidateIds,
} from "./documentRelationsSyncer";

type Props = {
  /** The existing document */
  document: Document;
  /** The new title */
  title?: string;
  /** The document icon */
  icon?: string | null;
  /** The document icon's color */
  color?: string | null;
  /** The new text content */
  text?: string;
  /** The version of the client editor that was used */
  editorVersion?: string;
  /** The ID of the template that was used */
  templateId?: string | null;
  /** If the document should be displayed full-width on the screen */
  fullWidth?: boolean;
  /** The cover displayed above the title, null to remove it */
  coverImage?: string | null;
  /** The vertical position of the cover image, as a percentage */
  coverPosition?: number | null;
  /** Whether the content of the document is locked against edits */
  locked?: boolean;
  /** The tags of the document, replacing the current ones */
  tags?: string[];
  /** Property values to change, by property id, null clears one */
  properties?: Record<string, unknown>;
  /** Display preferences for the document, merged with existing values */
  preferences?: DocumentPreferences | null;
  /** Whether insights should be visible on the document */
  insightsEnabled?: boolean;
  /** The edit mode: "replace", "append", "prepend", or "patch" */
  editMode?: TextEditMode;
  /** The document revision the changes are based on, the update is rejected if it no longer matches */
  lastRevision?: number;
  /** The markdown text to find when using "patch" edit mode */
  findText?: string;
  /** Whether the document should be published to the collection */
  publish?: boolean;
  /** The ID of the collection to publish the document to */
  collectionId?: string | null;
  /** The reason the document is archived or deleted. */
  deprecatedReason?: string | null;
  /** The IDs of the users that own the document */
  ownerIds?: string[];
};

/**
 * This command updates document properties. To update collaborative text state
 * use documentCollaborativeUpdater.
 *
 * @param Props The properties of the document to update
 * @returns Document The updated document
 */
export default async function documentUpdater(
  ctx: Context,
  {
    document,
    title,
    icon,
    color,
    text,
    editorVersion,
    templateId,
    fullWidth,
    coverImage,
    coverPosition,
    locked,
    tags,
    properties,
    preferences,
    insightsEnabled,
    editMode,
    findText,
    lastRevision,
    publish,
    collectionId,
    deprecatedReason,
    ownerIds,
  }: Props
): Promise<Document> {
  const { user } = ctx.auth;
  const { transaction } = ctx;
  const hasProperties =
    properties !== undefined && Object.keys(properties).length > 0;

  // A change of a two-way relation also writes the related documents. They
  // are locked together with this document, in the order of their ids and
  // before any other lock on a document, so that two updates of documents
  // that relate to each other do not wait for each other.
  if (hasProperties) {
    await lockRelatedDocuments(transaction, {
      teamId: document.teamId,
      ids: [
        document.id,
        ...relationCandidateIds(properties, document.properties),
      ],
    });
  }
  await Document.lockForStructureChange(document, transaction);

  const cId = collectionId || document.collectionId;
  const previousOwnerIds = document.ownerIds ?? [];

  if (ownerIds) {
    await document.setOwnerIds(ctx, ownerIds);
  }

  document.fill({
    title: title?.trim(),
    icon,
    color,
    editorVersion: editorVersion || undefined,
    templateId: templateId || undefined,
    fullWidth,
    coverImage,
    coverPosition,
    insightsEnabled,
  });

  if (hasProperties) {
    // The lock covers the properties as well as the text, for the API and for
    // MCP alike. Only the other side of a two-way relation is still written
    // in a locked document, see documentRelationsSyncer.
    if (document.isLocked) {
      throw ValidationError(
        "The document is locked and its properties cannot be changed"
      );
    }

    // The values are read again under the lock: the other side of a two-way
    // relation writes them without touching this instance, and a value that
    // was read earlier would undo that.
    const stored = await Document.unscoped().findOne({
      attributes: ["properties"],
      where: { id: document.id },
      transaction,
      paranoid: false,
      rejectOnEmpty: true,
    });
    document.set({ properties: stored.properties }, { raw: true });

    const collection = document.collectionId
      ? await Collection.unscoped().findOne({
          attributes: ["id", "propertyDefinitions"],
          where: { id: document.collectionId },
          transaction,
        })
      : null;
    const definitions = new Map(
      (collection?.propertyDefinitions ?? []).map((d) => [d.id, d])
    );

    // The stored object is replaced, not changed in place.
    const next = { ...document.properties };
    for (const [id, value] of Object.entries(properties)) {
      const definition = definitions.get(id);
      if (!definition) {
        throw ValidationError(`The property ${id} does not exist`);
      }
      const result = normalizePropertyValue(definition, value);
      if (!result.ok) {
        throw ValidationError(result.message);
      }
      if (result.value === null) {
        delete next[id];
      } else {
        next[id] = result.value;
      }
    }
    await documentRelationsSyncer(ctx, {
      document,
      definitions: [...definitions.values()],
      previous: document.properties,
      next,
    });
    document.properties = Object.keys(next).length ? next : null;
  }

  if (tags !== undefined) {
    document.tags = normalizeTags(tags);
  }

  // The position belongs to the cover image, so it is cleared with it.
  if (coverImage === null) {
    document.coverPosition = null;
  }

  // A change of the text is checked against the lock as it was before this
  // update, so that a document cannot be unlocked and edited in one request.
  if (text !== undefined && document.isLocked) {
    throw ValidationError("The document is locked and cannot be edited");
  }

  if (locked !== undefined && locked !== document.isLocked) {
    document.lockedAt = locked ? new Date() : null;
    document.lockedById = locked ? user.id : null;

    // Open collaboration connections keep the access they were given, so they
    // are closed and connect again as read-only or writable.
    await afterCommit(transaction, async () => {
      try {
        await AuthenticationExtension.invalidate({
          documentIds: [document.id],
        });
      } catch (err) {
        Logger.error(
          "Failed to close collaboration connections of a locked document",
          toError(err)
        );
      }
    });
  }
  if (preferences) {
    document.preferences = {
      ...document.preferences,
      ...preferences,
    };
  }
  if (text !== undefined) {
    document = DocumentHelper.applyMarkdownToDocument(
      document,
      await TextHelper.replaceImagesWithAttachments(ctx, text, user, {
        base64Only: true,
      }),
      editMode,
      findText,
      user.id
    );
  }

  // Serialize concurrent updates to the same document by taking a row-level
  // lock before writing. The wait is already bounded by the transaction's
  // lock_timeout. When lastRevision is provided it becomes part of the
  // predicate, so a document modified since that revision matches no row.
  if (transaction) {
    const locked = await Document.unscoped().findOne({
      attributes: ["id", "stateGeneration"],
      where: {
        id: document.id,
        ...(lastRevision !== undefined && { revisionCount: lastRevision }),
      },
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      paranoid: false,
    });

    if (!locked && lastRevision !== undefined) {
      throw DocumentConflictError();
    }

    // The text was applied to state read before the lock, which must not be
    // saved over state of a later generation.
    if (
      locked &&
      text !== undefined &&
      locked.stateGeneration !== document.stateGeneration
    ) {
      throw DocumentConflictError("Document was modified during the update");
    }
  }

  if (deprecatedReason !== undefined) {
    // Reload under the lock so a concurrent restore cannot leave a stale note.
    await document.reload({ transaction, paranoid: false });
    if (document.isActive) {
      throw ValidationError("The document must be archived or deleted");
    }
    document.deprecatedReason = deprecatedReason?.trim() || null;
    // Keep the archive attribution and time shown in the banner unchanged.
    if (document.changed("deprecatedReason")) {
      await document.saveWithCtx(ctx, { silent: true });
    }
    return document;
  }

  const changed = document.changed();
  const { collection } = document;

  if (publish && cId) {
    if (!document.collectionId) {
      document.collectionId = cId;
    }
    await document.publish(ctx, { collectionId: cId });
  } else if (changed) {
    document.lastModifiedById = user.id;
    document.updatedBy = user;
    await document.saveWithCtx(ctx);
  }

  if (document.ownerIds !== previousOwnerIds) {
    await document.grantOwnerAccess(
      ctx,
      difference(document.ownerIds, previousOwnerIds)
    );
  }

  // Publishing can move the document to another collection, and the save
  // hooks can attach a collection that has no membership data. Reload in
  // those cases so that policies stay accurate.
  if (publish || document.collection !== collection) {
    return await Document.findByPkWithCtx(ctx, document.id, {
      rejectOnEmpty: true,
    });
  }

  return document;
}
