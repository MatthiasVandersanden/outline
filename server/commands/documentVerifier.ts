import { Document, Event } from "@server/models";
import type { Context } from "@server/types";

type Props = {
  /** The document to verify, or to remove the verification from */
  document: Document;
  /** Whether the document is verified, otherwise the verification is removed */
  verified: boolean;
  /** When the verification expires. Null or undefined means it does not. */
  expiresAt?: Date | null;
};

/**
 * This command marks a document as verified by the current user, or removes
 * the verification. The verifier owns keeping the document up to date and is
 * notified when the verification expires.
 *
 * @param ctx The request context, with a transaction.
 * @param props The document, whether it is verified, and the expiry.
 * @returns the document with the verification fields updated.
 */
export default async function documentVerifier(
  ctx: Context,
  { document, verified, expiresAt }: Props
): Promise<Document> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  if (!verified && !document.verifiedAt) {
    return document;
  }

  const values = {
    verifiedAt: verified ? new Date() : null,
    verifiedById: verified ? user.id : null,
    verificationExpiresAt: verified ? (expiresAt ?? null) : null,
    verificationExpiryNotifiedAt: null,
  };

  // Verifying is not an edit: the update skips the hooks that add a revision
  // and a collaborator, and keeps the time of the last edit.
  await Document.unscoped().update(values, {
    where: { id: document.id },
    transaction,
    hooks: false,
    silent: true,
  });

  // The instance is not saved again in this request, so the values are set
  // only for the response.
  document.set(values, { raw: true });
  document.verifiedBy = verified ? user : null;

  await Event.createFromContext(ctx, {
    name: verified ? "documents.verify" : "documents.unverify",
    documentId: document.id,
    collectionId: document.collectionId,
  });

  return document;
}
