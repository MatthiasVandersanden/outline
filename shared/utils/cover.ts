import { validateColorHex } from "./color";

/** The prefix of a cover that is a color rather than an image. */
export const coverColorPrefix = "color:";

/** The longest value that can be stored as a cover. */
export const coverMaxLength = 2048;

/** The position of a cover image that has none stored, as a percentage. */
export const coverDefaultPosition = 50;

const attachmentPath =
  /^\/api\/attachments\.redirect\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const signedFilePath = /^\/api\/files\.get\?sig=[A-Za-z0-9._-]+$/;

/** A cover as it is displayed. */
export type Cover =
  | {
      /** The cover is a color. */
      type: "color";
      /** The color as hex. */
      color: string;
    }
  | {
      /** The cover is an image. */
      type: "image";
      /** The URL of the image. */
      url: string;
    };

/**
 * Parse the cover of a document. A cover is either a color, an uploaded
 * attachment, or an image at an HTTPS URL. For a public share the server
 * replaces an attachment by a signed file path, see `isSignedCover`.
 *
 * @param value the stored value.
 * @returns the cover, or undefined if the value is empty or not a valid cover.
 */
export function parseCover(
  value: string | null | undefined
): Cover | undefined {
  if (!value || value.length > coverMaxLength) {
    return undefined;
  }

  if (value.startsWith(coverColorPrefix)) {
    const color = value.slice(coverColorPrefix.length);
    return validateColorHex(color) ? { type: "color", color } : undefined;
  }

  if (attachmentPath.test(value) || signedFilePath.test(value)) {
    return { type: "image", url: value };
  }

  try {
    const url = new URL(value);
    return url.protocol === "https:"
      ? { type: "image", url: value }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a cover is a signed path to a file of this installation. The server
 * presents the cover of a publicly shared document this way, because visitors
 * of a share cannot load attachments. Such a path expires, so it is never
 * stored as a cover.
 *
 * @param value the cover value.
 * @returns true if the value is a signed file path.
 */
export function isSignedCover(value: string | null | undefined): boolean {
  return !!value && signedFilePath.test(value);
}

/**
 * Get the id of the attachment that a cover refers to.
 *
 * @param value the stored value.
 * @returns the attachment id, or undefined if the cover is not an attachment.
 */
export function coverAttachmentId(
  value: string | null | undefined
): string | undefined {
  if (!value || !attachmentPath.test(value)) {
    return undefined;
  }
  return value.slice(value.indexOf("=") + 1);
}
