import { createHash } from "node:crypto";
import type { Node } from "prosemirror-model";
import { HeadingSlugger } from "@shared/editor/lib/headingToSlug";
import textBetween from "@shared/editor/lib/textBetween";
import type {
  PropertyDefinition,
  PropertyValue,
  PropertyValues,
} from "@shared/types";
import { PropertyType } from "@shared/types";

/** Where the text of a chunk comes from. */
export enum ChunkSource {
  /** A section of the document content. */
  Document = "document",
  /** A comment on the document. */
  Comment = "comment",
  /** The property values of the document as a database row. */
  Properties = "properties",
}

/** A passage of a document that is embedded and searched on its own. */
export interface Chunk {
  /** Where the text comes from. */
  source: ChunkSource;
  /** The id of the comment, for a comment chunk. */
  sourceId: string | null;
  /** The path of headings above the text, or a label for other sources. */
  heading: string | null;
  /** The anchor of the nearest heading above the text, if any. */
  anchor: string | null;
  /** The plain text of the chunk. */
  text: string;
}

/** A comment to index, with the name of its author. */
export interface ChunkComment {
  /** The id of the comment. */
  id: string;
  /** The plain text of the comment. */
  text: string;
  /** The name of the author, if known. */
  authorName?: string;
}

/**
 * Splits documents, comments and property values into chunks of plain text
 * that are small enough to embed and to return as search results.
 */
export class ChunkHelper {
  /** The maximum length of the text of a chunk, in characters. */
  public static readonly maxLength = 1500;

  /** How many characters of a split text are repeated in the next chunk. */
  public static readonly overlap = 200;

  /** The separator between the headings of a heading path. */
  public static readonly headingSeparator = " › ";

  /**
   * Splits the content of a document into chunks. A chunk never spans a
   * heading, so that it can link to the section it belongs to, and blocks are
   * kept together until the maximum length is reached.
   *
   * @param node the document content.
   * @returns the chunks in document order.
   */
  public static fromDocument(node: Node): Chunk[] {
    const chunks: Chunk[] = [];
    const slugger = new HeadingSlugger();
    const headings: { level: number; text: string }[] = [];
    let anchor: string | null = null;
    let buffer: string[] = [];
    let bufferLength = 0;

    const flush = () => {
      const text = buffer.join("\n").trim();
      buffer = [];
      bufferLength = 0;
      if (!text) {
        return;
      }
      const heading =
        headings.map((h) => h.text).join(ChunkHelper.headingSeparator) || null;
      for (const part of ChunkHelper.splitText(text)) {
        chunks.push({
          source: ChunkSource.Document,
          sourceId: null,
          heading,
          anchor,
          text: part,
        });
      }
    };

    node.forEach((child) => {
      if (child.type.name === "heading") {
        flush();
        const level = Number(child.attrs.level) || 1;
        while (
          headings.length &&
          headings[headings.length - 1].level >= level
        ) {
          headings.pop();
        }
        headings.push({ level, text: child.textContent.trim() });
        anchor = slugger.slug(child);
        return;
      }

      // Nested headings (eg. in tables) affect the numbering of duplicate
      // anchors, as in DocumentHelper.getAnchorContent.
      child.descendants((nested) => {
        if (nested.type.name === "heading") {
          slugger.slug(nested);
        }
      });

      const text = textBetween(child, 0, child.content.size).trim();
      if (!text) {
        return;
      }
      if (bufferLength && bufferLength + text.length > ChunkHelper.maxLength) {
        flush();
      }
      buffer.push(text);
      bufferLength += text.length + 1;
    });
    flush();

    return chunks;
  }

  /**
   * Turns comments into chunks, one or more per comment.
   *
   * @param comments the comments with their plain text.
   * @returns the chunks.
   */
  public static fromComments(comments: ChunkComment[]): Chunk[] {
    return comments.flatMap((comment) =>
      ChunkHelper.splitText(comment.text.trim()).map((text) => ({
        source: ChunkSource.Comment,
        sourceId: comment.id,
        heading: comment.authorName
          ? `Comment by ${comment.authorName}`
          : "Comment",
        anchor: null,
        text,
      }))
    );
  }

  /**
   * Turns the property values of a document into a chunk with one line per
   * property, as "Name: value". Calculated properties and relations are left
   * out, the latter so that titles of documents the reader may not see are
   * not returned.
   *
   * @param definitions the property definitions of the collection.
   * @param values the property values of the document.
   * @param userNames the names of users, by id, for user properties.
   * @returns the chunks, empty when no property has a value.
   */
  public static fromProperties(
    definitions: PropertyDefinition[],
    values: PropertyValues,
    userNames: Map<string, string>
  ): Chunk[] {
    const lines: string[] = [];

    for (const definition of definitions) {
      const text = ChunkHelper.propertyText(
        definition,
        values[definition.id],
        userNames
      );
      if (text) {
        lines.push(`${definition.name}: ${text}`);
      }
    }

    if (!lines.length) {
      return [];
    }

    return ChunkHelper.splitText(lines.join("\n")).map((text) => ({
      source: ChunkSource.Properties,
      sourceId: null,
      heading: "Properties",
      anchor: null,
      text,
    }));
  }

  /**
   * Returns the text that is embedded for a chunk. The document title and
   * heading path give the model the context of the passage.
   *
   * @param title the title of the document.
   * @param chunk the chunk.
   * @returns the text to embed.
   */
  public static embeddingInput(title: string, chunk: Chunk): string {
    const context = [title.trim(), chunk.heading].filter(Boolean).join("\n");
    return context ? `${context}\n\n${chunk.text}` : chunk.text;
  }

  /**
   * Returns a hash of the embedding input and model, so that an embedding is
   * only created again when either changes.
   *
   * @param model the name of the embedding model.
   * @param input the text to embed.
   * @returns the hash as hex.
   */
  public static hash(model: string, input: string): string {
    return createHash("sha256").update(`${model}\n${input}`).digest("hex");
  }

  /**
   * Splits a text into parts of at most the maximum length, preferring to
   * break at a line or word boundary and repeating some text between parts.
   *
   * @param text the text to split.
   * @returns the parts, empty for an empty text.
   */
  public static splitText(text: string): string[] {
    if (!text) {
      return [];
    }
    if (text.length <= ChunkHelper.maxLength) {
      return [text];
    }

    const parts: string[] = [];
    let start = 0;

    while (start < text.length) {
      let end = Math.min(text.length, start + ChunkHelper.maxLength);

      if (end < text.length) {
        const minEnd = start + ChunkHelper.maxLength / 2;
        const lineBreak = text.lastIndexOf("\n", end);
        const space = text.lastIndexOf(" ", end);
        if (lineBreak > minEnd) {
          end = lineBreak;
        } else if (space > minEnd) {
          end = space;
        }
      }

      const part = text.slice(start, end).trim();
      if (part) {
        parts.push(part);
      }
      if (end >= text.length) {
        break;
      }

      // Start the next part at a word boundary within the overlap.
      let next = Math.max(end - ChunkHelper.overlap, start + 1);
      const boundary = text.indexOf(" ", next);
      if (boundary !== -1 && boundary < end) {
        next = boundary + 1;
      }
      start = next;
    }

    return parts;
  }

  private static propertyText(
    definition: PropertyDefinition,
    value: PropertyValue | undefined,
    userNames: Map<string, string>
  ): string | undefined {
    if (value === null || value === undefined || value === "") {
      return undefined;
    }

    const optionName = (id: string) =>
      definition.options?.find((option) => option.id === id)?.name;

    switch (definition.type) {
      case PropertyType.Select:
        return typeof value === "string" ? optionName(value) : undefined;
      case PropertyType.MultiSelect:
        return Array.isArray(value)
          ? value
              .map(optionName)
              .filter((name) => name !== undefined)
              .join(", ") || undefined
          : undefined;
      case PropertyType.User: {
        const ids = Array.isArray(value) ? value : [String(value)];
        return (
          ids
            .map((id) => userNames.get(id))
            .filter((name) => name !== undefined)
            .join(", ") || undefined
        );
      }
      case PropertyType.Checkbox:
        return value === true ? "Yes" : "No";
      case PropertyType.UniqueId:
        return `${definition.prefix ?? ""}${value}`;
      case PropertyType.Location: {
        // A location is "lat,lng" followed by an optional name.
        const text = String(value);
        const name = text.replace(/^\s*-?[\d.]+\s*,\s*-?[\d.]+\s*/, "").trim();
        return name || text;
      }
      case PropertyType.Relation:
      case PropertyType.Rollup:
      case PropertyType.Formula:
      case PropertyType.CreatedBy:
      case PropertyType.UpdatedBy:
      case PropertyType.CreatedAt:
      case PropertyType.UpdatedAt:
        return undefined;
      default:
        return Array.isArray(value) ? value.join(", ") : String(value);
    }
  }
}
