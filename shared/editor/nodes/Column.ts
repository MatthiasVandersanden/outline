import type { NodeSpec, Node as ProsemirrorNode } from "prosemirror-model";
import { layoutFence } from "../lib/layout";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import layoutContainer from "../rules/layout";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/**
 * A single column in a row of columns.
 */
export default class Column extends Node {
  get name() {
    return "column";
  }

  get markdownToken() {
    return "container_column";
  }

  get rulePlugins() {
    return [layoutContainer("column")];
  }

  get schema(): NodeSpec {
    return {
      content: "block+",
      isolating: true,
      selectable: false,
      draggable: false,
      parseDOM: [{ tag: `div.${EditorStyleHelper.column}` }],
      toDOM: () => ["div", { class: EditorStyleHelper.column }, 0],
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    const fence = layoutFence(node);
    state.write("\n");
    state.write(`${fence} column\n`);
    state.renderContent(node);
    state.ensureNewLine();
    state.write(fence);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { block: "column" };
  }
}
