import type { ProsemirrorData } from "@shared/types";
import { parseCover } from "@shared/utils/cover";

/** The kinds of block that the small rendering of a page can show. */
export type PreviewBlockKind =
  | "heading"
  | "text"
  | "item"
  | "quote"
  | "code"
  | "notice"
  | "image"
  | "table"
  | "rule";

/** One block in the small rendering of a page. */
export interface PreviewBlock {
  /** What the block is drawn as. */
  kind: PreviewBlockKind;
  /** The text of the block, shortened. */
  text: string;
  /** The level of a heading, from 1 to 4. */
  level?: number;
  /** The URL of an image. */
  src?: string;
}

/** The most blocks that a small rendering holds. */
export const previewMaxBlocks = 12;

const maxText = 160;

const kinds: Record<string, PreviewBlockKind> = {
  blockquote: "quote",
  code_block: "code",
  code_fence: "code",
  container_notice: "notice",
  database: "table",
  hr: "rule",
  table: "table",
};

const lists = new Set(["bullet_list", "ordered_list", "checkbox_list"]);

/**
 * Reduce the content of a document to the few simple blocks that a small
 * rendering of the page shows: its first headings, paragraphs, list items,
 * images and so on.
 *
 * @param data the content of the document, if it is loaded.
 * @param max the most blocks to return.
 * @returns the blocks, empty if the document has nothing to show.
 */
export function previewBlocks(
  data: ProsemirrorData | null | undefined,
  max = previewMaxBlocks
): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];

  for (const node of data?.content ?? []) {
    if (blocks.length >= max) {
      break;
    }
    blocks.push(...blocksOf(node));
  }

  return blocks.slice(0, max);
}

function blocksOf(node: ProsemirrorData): PreviewBlock[] {
  if (lists.has(node.type)) {
    return (node.content ?? [])
      .map((item) => ({ kind: "item" as const, text: textOf(item) }))
      .filter((block) => block.text);
  }

  const image = imageOf(node);

  if (image) {
    return [{ kind: "image", text: "", src: image }];
  }

  if (node.type === "heading") {
    const level = Number(node.attrs?.level) || 1;
    const text = textOf(node);
    return text ? [{ kind: "heading", text, level }] : [];
  }

  const kind = kinds[node.type];

  if (kind === "rule" || kind === "table") {
    return [{ kind, text: "" }];
  }

  const text = textOf(node);
  return text ? [{ kind: kind ?? "text", text }] : [];
}

/**
 * The image that a block consists of: the block itself, or the only thing in
 * a paragraph. Only an image that could also be a cover is used.
 */
function imageOf(node: ProsemirrorData): string | undefined {
  const target =
    node.type === "paragraph" && node.content?.length === 1
      ? node.content[0]
      : node;

  if (target.type !== "image") {
    return undefined;
  }
  const src = target.attrs?.src;
  const cover = typeof src === "string" ? parseCover(src) : undefined;
  return cover?.type === "image" ? cover.url : undefined;
}

function textOf(node: ProsemirrorData): string {
  let text = "";

  const visit = (current: ProsemirrorData) => {
    if (text.length >= maxText) {
      return;
    }

    if (current.text) {
      text += current.text;
    }

    for (const child of current.content ?? []) {
      visit(child);
    }

    if (current.content?.length && current !== node) {
      text += " ";
    }
  };
  visit(node);

  return text.replace(/\s+/g, " ").trim().slice(0, maxText);
}
