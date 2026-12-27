import type Token from "markdown-it/lib/token.mjs";
import type { NodeSpec, Node as ProsemirrorNode } from "prosemirror-model";
import { layoutFence } from "../lib/layout";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import layoutContainer from "../rules/layout";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/** The most tabs that a container can have. */
export const maxTabs = 10;

/**
 * A single panel in a tabs container.
 */
export default class Tab extends Node {
  get name() {
    return "tab";
  }

  get markdownToken() {
    return "container_tab";
  }

  get rulePlugins() {
    return [layoutContainer("tab")];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        title: {
          default: "",
          validate: "string",
        },
      },
      content: "block+",
      isolating: true,
      selectable: false,
      draggable: false,
      parseDOM: [
        {
          tag: `div.${EditorStyleHelper.tab}`,
          getAttrs: (dom: HTMLElement) => ({
            title: dom.dataset.title ?? "",
          }),
        },
      ],
      toDOM: (node) => [
        "div",
        { class: EditorStyleHelper.tab, "data-title": node.attrs.title },
        0,
      ],
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    const fence = layoutFence(node);
    const title = String(node.attrs.title ?? "")
      .replace(/\s+/g, " ")
      .trim();
    state.write("\n");
    state.write(`${fence} tab${title ? ` ${title}` : ""}\n`);
    state.renderContent(node);
    state.ensureNewLine();
    state.write(fence);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      block: "tab",
      getAttrs: (tok: Token) => ({
        title: tok.info.trim().replace(/^tab\s*/, ""),
      }),
    };
  }
}
