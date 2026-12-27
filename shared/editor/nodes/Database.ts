import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import {
  DatabaseScope,
  parseDatabaseAttrs,
  sanitizeDatabaseAttrs,
} from "../../utils/database";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockPayload from "../rules/blockPayload";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/**
 * A block that shows documents as the rows of a database, with their
 * properties as columns. The rows are the documents nested in the document
 * that contains the block, or all documents of its collection. The block
 * stores its saved views: their layout, filters, sorts and hidden properties.
 *
 * The interactive view needs the stores of the app, so the app registers a
 * subclass that sets `component`. Without it the block is a placeholder.
 */
export default class Database extends Node {
  get name() {
    return "database";
  }

  get rulePlugins() {
    return [blockPayload("database")];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        scope: { default: DatabaseScope.Children },
        sourceId: { default: undefined },
        views: { default: [] },
      },
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [
        {
          tag: `div.${EditorStyleHelper.database}`,
          getAttrs: (dom: HTMLElement) => ({
            ...parseDatabaseAttrs(dom.getAttribute("data-database")),
          }),
        },
      ],
      toDOM: (node) => [
        "div",
        {
          class: EditorStyleHelper.database,
          "data-database": JSON.stringify(sanitizeDatabaseAttrs(node.attrs)),
        },
      ],
    };
  }

  /** The stores are not available when exporting on the server. */
  get allowComponentInStaticHTML() {
    return false;
  }

  commands({ type }: { type: NodeType }) {
    return (): Command => (state, dispatch) => {
      dispatch?.(
        state.tr
          .replaceSelectionWith(
            type.create({ ...sanitizeDatabaseAttrs(undefined) })
          )
          .scrollIntoView()
      );
      return true;
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write(
      `[[database ${JSON.stringify(sanitizeDatabaseAttrs(node.attrs))}]]`
    );
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      node: "database",
      getAttrs: (token: Token) => ({
        ...parseDatabaseAttrs(token.attrGet("payload")),
      }),
    };
  }
}
