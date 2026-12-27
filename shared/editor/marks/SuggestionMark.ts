import type { MarkSpec } from "prosemirror-model";
import { v4 as uuidv4 } from "uuid";
import { parseSuggestionAttrs } from "../lib/suggestions";
import type { SuggestionAttrs, SuggestionKind } from "../lib/suggestions";
import criticMarkup from "../rules/criticMarkup";
import Mark from "./Mark";

/**
 * The base of the two marks that record a suggested change: content that an
 * author proposes to add or to remove. The marks are part of the document, so
 * suggestions are shared with everyone who works on it.
 *
 * In Markdown the marks are written as CriticMarkup, which does not keep the
 * author or the time of the suggestion.
 */
export abstract class SuggestionMark extends Mark {
  /** Whether the mark is an insertion or a deletion. */
  abstract get kind(): SuggestionKind;

  get name(): string {
    return this.kind;
  }

  get schema(): MarkSpec {
    return {
      inclusive: false,
      attrs: {
        id: { validate: "string" },
        userId: { default: null, validate: "string|null" },
        createdAt: { default: null, validate: "string|null" },
      },
      parseDOM: [
        {
          tag: `${this.tag}[data-suggestion-id]`,

          // The tags are also used by other marks, such as strikethrough.
          priority: 60,
          getAttrs: (dom: HTMLElement) =>
            parseSuggestionAttrs(
              dom.dataset.suggestionId,
              dom.dataset.userId,
              dom.dataset.createdAt
            ) ?? false,
        },
      ],
      toDOM: (mark) => [
        this.tag,
        {
          class: this.className,
          "data-suggestion-id": mark.attrs.id,
          "data-user-id": mark.attrs.userId ?? undefined,
          "data-created-at": mark.attrs.createdAt ?? undefined,
        },
        0,
      ],
    };
  }

  get rulePlugins() {
    return [
      criticMarkup({
        mark: this.name,
        open: this.open,
        close: this.close,
        tag: this.tag,
      }),
    ];
  }

  commands() {
    return undefined;
  }

  toMarkdown() {
    return {
      open: this.open,
      close: this.close,
      mixable: true,
      expelEnclosingWhitespace: false,
    };
  }

  parseMarkdown() {
    return {
      mark: this.name,
      getAttrs: (): SuggestionAttrs => ({
        id: uuidv4(),
        userId: null,
        createdAt: null,
      }),
    };
  }

  /** The HTML tag that the mark is rendered as. */
  protected abstract get tag(): string;

  /** The class name of the rendered element. */
  protected abstract get className(): string;

  /** The characters that start the mark in Markdown. */
  protected abstract get open(): string;

  /** The characters that end the mark in Markdown. */
  protected abstract get close(): string;
}
