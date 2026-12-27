import { JSDOM } from "jsdom";
import {
  bookmarkUrl,
  sanitizeBookmarkAttrs,
  type BookmarkMetadata,
} from "@shared/utils/bookmark";
import { errToString } from "@shared/utils/error";
import { Second } from "@shared/utils/time";
import Logger from "@server/logging/Logger";
import fetch, { chromeUserAgent } from "./fetch";

/** The most bytes of a page that are read to find its metadata. */
export const maxMetadataBytes = 512 * 1024;

/** The time limit for the request and for reading the page. */
const timeout = Second.ms * 5;

/** The most redirects that are followed. */
const maxRedirects = 3;

const htmlTypes = ["text/html", "application/xhtml+xml"];

/** Metadata with no values, for a page that has none or cannot be read. */
export const emptyLinkMetadata: BookmarkMetadata = {
  title: null,
  description: null,
  image: null,
  favicon: null,
};

/**
 * Resolve an address found in a page against the address of the page.
 *
 * @param value the address as written in the page.
 * @param base the address of the page.
 * @returns the absolute http or https address, or null.
 */
function absoluteUrl(
  value: string | null | undefined,
  base: string
): string | null {
  if (!value) {
    return null;
  }
  try {
    return bookmarkUrl(new URL(value.trim(), base).href);
  } catch {
    return null;
  }
}

/**
 * Read the title, description, preview image and icon of a web page from its
 * HTML. Open Graph and Twitter card tags are preferred over the plain HTML
 * ones. The result is sanitized, as the page is not trusted.
 *
 * @param html the HTML of the page, possibly cut off.
 * @param url the address of the page, which relative addresses resolve against.
 * @returns the metadata, with null for every value that the page does not have.
 */
export function parseLinkMetadata(html: string, url: string): BookmarkMetadata {
  // Scripts are not run and resources are not loaded by default.
  const { document } = new JSDOM(html).window;

  const meta = (...names: string[]): string | null => {
    for (const name of names) {
      const content = document
        .querySelector(`meta[property="${name}" i], meta[name="${name}" i]`)
        ?.getAttribute("content")
        ?.trim();
      if (content) {
        return content;
      }
    }
    return null;
  };

  const icon = document
    .querySelector(
      'link[rel~="icon" i], link[rel="shortcut icon" i], link[rel~="apple-touch-icon" i]'
    )
    ?.getAttribute("href");

  const { href: _href, ...metadata } = sanitizeBookmarkAttrs({
    title: meta("og:title", "twitter:title") ?? document.title,
    description: meta("og:description", "twitter:description", "description"),
    image: absoluteUrl(
      meta("og:image:secure_url", "og:image", "twitter:image"),
      url
    ),
    favicon: absoluteUrl(icon, url) ?? absoluteUrl("/favicon.ico", url),
  });

  return metadata;
}

/**
 * Read the start of a response body as text, and stop the download once the
 * limit is reached.
 *
 * @param body the response body.
 * @param limit the most bytes to read.
 * @returns the text that was read.
 */
async function readStart(
  body: NodeJS.ReadableStream,
  limit: number
): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    chunks.push(buffer.subarray(0, limit - size));
    size += buffer.length;
    if (size >= limit) {
      break;
    }
  }

  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Fetch a web page and read its metadata for a bookmark. Private addresses
 * are never requested, whatever the installation allows for integrations,
 * because the content of the page is returned to the user.
 *
 * @param url the http or https address of the page.
 * @returns the metadata, empty if the page cannot be read or is not HTML.
 */
export async function fetchLinkMetadata(
  url: string
): Promise<BookmarkMetadata> {
  // Aborting stops the download of a body that is not read to its end.
  const controller = new AbortController();

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      follow: maxRedirects,
      timeout,
      signal: controller.signal,
      allowIPAddressList: [],
      headers: {
        Accept: htmlTypes.join(", "),
        "User-Agent": chromeUserAgent,
      },
    });

    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();

    if (!response.ok || !contentType || !htmlTypes.includes(contentType)) {
      return emptyLinkMetadata;
    }

    const html = await readStart(response.body, maxMetadataBytes);

    // Relative addresses resolve against the page that answered, which is
    // not the requested one after a redirect.
    return parseLinkMetadata(html, bookmarkUrl(response.url) ?? url);
  } catch (err) {
    // The error can describe an internal host, so it is only logged.
    Logger.debug("http", "Failed to read link metadata", {
      error: errToString(err),
    });
    return emptyLinkMetadata;
  } finally {
    controller.abort();
  }
}
