import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { isUUID } from "validator";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockPayload from "../rules/blockPayload";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/**
 * Read the id of the source document of a synced block.
 *
 * @param value the stored value.
 * @returns the id if it is a valid document id, otherwise null.
 */
export function syncedDocumentId(value: unknown): string | null {
  return typeof value === "string" && isUUID(value) ? value : null;
}

/**
 * A block that shows the content of another document in place. The content
 * lives in the source document, so every synced block of the same source
 * shows the same content, and a change to the source shows everywhere.
 *
 * The content needs the stores of the app, so the app registers a subclass
 * that sets `component`. Without it the block is a placeholder.
 */
export default class SyncedBlock extends Node {
  get name() {
    return "synced_block";
  }

  get rulePlugins() {
    return [blockPayload("synced_block", "synced")];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        documentId: { default: null },
      },
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [
        {
          tag: `div.${EditorStyleHelper.syncedBlock}`,
          getAttrs: (dom: HTMLElement) => ({
            documentId: syncedDocumentId(dom.getAttribute("data-document-id")),
          }),
        },
      ],
      toDOM: (node) => {
        const documentId = syncedDocumentId(node.attrs.documentId);

        return [
          "div",
          {
            class: EditorStyleHelper.syncedBlock,
            ...(documentId ? { "data-document-id": documentId } : {}),
          },
        ];
      },
    };
  }

  /** The stores are not available when exporting on the server. */
  get allowComponentInStaticHTML() {
    return false;
  }

  commands({ type }: { type: NodeType }) {
    return (attrs?: Record<string, unknown>): Command =>
      (state, dispatch) => {
        dispatch?.(
          state.tr
            .replaceSelectionWith(
              type.create({ documentId: syncedDocumentId(attrs?.documentId) })
            )
            .scrollIntoView()
        );
        return true;
      };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write(`[[synced ${syncedDocumentId(node.attrs.documentId) ?? ""}]]`);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      node: "synced_block",
      getAttrs: (token: Token) => ({
        documentId: syncedDocumentId(token.attrGet("payload")?.trim()),
      }),
    };
  }
}
