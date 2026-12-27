import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import type {
  DOMOutputSpec,
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import {
  bookmarkHost,
  parseBookmarkAttrs,
  sanitizeBookmarkAttrs,
  type BookmarkAttrs,
} from "../../utils/bookmark";
import { sanitizeUrl } from "../../utils/urls";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockPayload from "../rules/blockPayload";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/**
 * The attributes of a bookmark without the empty ones, for a compact stored
 * form.
 *
 * @param attrs the attributes.
 * @returns the attributes that have a value.
 */
function compact(attrs: BookmarkAttrs): Partial<BookmarkAttrs> {
  return Object.fromEntries(
    Object.entries(attrs).filter(([, value]) => value !== null)
  );
}

/**
 * A link to a web page shown as a card with the title, description, icon and
 * preview image of the page. Only the address is needed, the other attributes
 * are filled in by the app when the bookmark is created.
 */
export default class Bookmark extends Node {
  get name() {
    return "bookmark";
  }

  get rulePlugins() {
    return [blockPayload("bookmark"), dropBookmarksWithoutAddress];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        href: { default: null },
        title: { default: null },
        description: { default: null },
        image: { default: null },
        favicon: { default: null },
      },
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [
        {
          tag: `a.${EditorStyleHelper.bookmark}`,
          // Before the rule that reads any anchor as a link.
          priority: 60,
          getAttrs: (dom: HTMLElement) => {
            const attrs = parseBookmarkAttrs(dom.getAttribute("data-bookmark"));
            return attrs.href ? { ...attrs } : false;
          },
        },
      ],
      toDOM: (node) => {
        const attrs = sanitizeBookmarkAttrs(node.attrs);
        const { href, image, favicon } = attrs;
        const name = EditorStyleHelper.bookmark;
        const imageAttrs = {
          alt: "",
          loading: "lazy",
          referrerpolicy: "no-referrer",
          draggable: "false",
        };

        const text: DOMOutputSpec[] = [
          ["div", { class: `${name}-title` }, attrs.title ?? href ?? ""],
        ];
        if (attrs.description) {
          text.push([
            "div",
            { class: `${name}-description` },
            attrs.description,
          ]);
        }
        text.push([
          "div",
          { class: `${name}-url` },
          ...(favicon
            ? [
                [
                  "img",
                  {
                    ...imageAttrs,
                    class: `${name}-favicon`,
                    src: sanitizeUrl(favicon),
                  },
                ] satisfies DOMOutputSpec,
              ]
            : []),
          ["span", href ? bookmarkHost(href) : ""],
        ]);

        return [
          "a",
          {
            class: name,
            ...(href ? { href: sanitizeUrl(href) } : {}),
            target: "_blank",
            rel: "noopener noreferrer nofollow",
            "data-bookmark": JSON.stringify(compact(attrs)),
          },
          ["div", { class: `${name}-text` }, ...text],
          ...(image
            ? [
                [
                  "img",
                  {
                    ...imageAttrs,
                    class: `${name}-image`,
                    src: sanitizeUrl(image),
                  },
                ] satisfies DOMOutputSpec,
              ]
            : []),
        ];
      },
    };
  }

  commands({ type }: { type: NodeType }) {
    return (attrs?: Record<string, unknown>): Command =>
      (state, dispatch) => {
        const bookmark = sanitizeBookmarkAttrs(attrs);
        if (!bookmark.href) {
          return false;
        }

        dispatch?.(
          state.tr
            .replaceSelectionWith(type.create({ ...bookmark }))
            .scrollIntoView()
        );
        return true;
      };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write(
      `[[bookmark ${JSON.stringify(compact(sanitizeBookmarkAttrs(node.attrs)))}]]`
    );
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      node: "bookmark",
      getAttrs: (token: Token) => ({
        ...parseBookmarkAttrs(token.attrGet("payload")),
      }),
    };
  }
}

/**
 * A markdown-it plugin that removes bookmark lines without a valid address,
 * which would otherwise become blocks that open nothing.
 */
function dropBookmarksWithoutAddress(md: MarkdownIt): void {
  md.core.ruler.push("bookmark_address", (state) => {
    state.tokens = state.tokens.filter(
      (token) =>
        token.type !== "bookmark" ||
        !!parseBookmarkAttrs(token.attrGet("payload")).href
    );
  });
}
