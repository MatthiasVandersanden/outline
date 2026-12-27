import { validateColorHex } from "./color";

/** The prefix of a cover that is a color rather than an image. */
export const coverColorPrefix = "color:";

/** The longest value that can be stored as a cover. */
export const coverMaxLength = 2048;

/** The position of a cover image that has none stored, as a percentage. */
export const coverDefaultPosition = 50;

const attachmentPath =
  /^\/api\/attachments\.redirect\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
 * Parse the stored cover of a document. A cover is either a color, an uploaded
 * attachment, or an image at an HTTPS URL.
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

  if (attachmentPath.test(value)) {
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
