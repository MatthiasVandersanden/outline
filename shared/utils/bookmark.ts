/** The attributes of a bookmark block. */
export interface BookmarkAttrs {
  /** The address that the bookmark opens. Null until the user has set one. */
  href: string | null;
  /** The title of the page. */
  title: string | null;
  /** A short description of the page. */
  description: string | null;
  /** The address of a preview image of the page. */
  image: string | null;
  /** The address of the icon of the site. */
  favicon: string | null;
}

/** The metadata of a web page that fills a bookmark. */
export type BookmarkMetadata = Omit<BookmarkAttrs, "href">;

/** Limits on the attributes of a bookmark block. */
export const BookmarkValidation = {
  /** The maximum length of an address. */
  maxUrlLength: 2048,
  /** The maximum length of the title. */
  maxTitleLength: 300,
  /** The maximum length of the description. */
  maxDescriptionLength: 500,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Check that a value is an absolute http or https address.
 *
 * @param value the value to check.
 * @returns the normalized address, or null if the value is not one.
 */
export function bookmarkUrl(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > BookmarkValidation.maxUrlLength
  ) {
    return null;
  }

  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Reduce a value to one line of text of a maximum length.
 *
 * @param value the value to read.
 * @param max the maximum length.
 * @returns the text, or null if the value has no text.
 */
function line(value: unknown, max: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  return value.replace(/\s+/g, " ").trim().slice(0, max) || null;
}

/**
 * Check the attributes of a bookmark block. The attributes come from the
 * document or from another web site, so every part that is not valid is
 * dropped.
 *
 * @param value the attributes as they are stored or received.
 * @returns valid attributes.
 */
export function sanitizeBookmarkAttrs(value: unknown): BookmarkAttrs {
  const input = isRecord(value) ? value : {};

  return {
    href: bookmarkUrl(input.href),
    title: line(input.title, BookmarkValidation.maxTitleLength),
    description: line(
      input.description,
      BookmarkValidation.maxDescriptionLength
    ),
    image: bookmarkUrl(input.image),
    favicon: bookmarkUrl(input.favicon),
  };
}

/**
 * Read the attributes of a bookmark block from their JSON form.
 *
 * @param json the JSON text.
 * @returns valid attributes, all null if the text is not valid JSON.
 */
export function parseBookmarkAttrs(
  json: string | null | undefined
): BookmarkAttrs {
  try {
    return sanitizeBookmarkAttrs(JSON.parse(json ?? ""));
  } catch {
    return sanitizeBookmarkAttrs(undefined);
  }
}

/**
 * The host of an address, for display.
 *
 * @param href the address.
 * @returns the host without `www.`, or the address if it cannot be parsed.
 */
export function bookmarkHost(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
}
