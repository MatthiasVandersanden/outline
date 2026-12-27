import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { v4 as uuidv4 } from "uuid";
import { parseButtonAttrs, sanitizeButtonAttrs } from "../../utils/button";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockPayload from "../rules/blockPayload";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";

/**
 * Identifies the buttons that this page wrote to the clipboard. A button
 * pasted from anywhere else keeps its label and loses its steps, so that
 * another website cannot hand the user a button that is already set up.
 */
const origin = uuidv4();

/**
 * A block that shows a button. A click runs the steps that the block stores:
 * insert a template, create a document, set properties of the document, or
 * open a link.
 *
 * Running the steps needs the stores of the app, so the app registers a
 * subclass that sets `component`. Without it the block shows only its label.
 */
export default class Button extends Node {
  get name() {
    return "button";
  }

  get rulePlugins() {
    return [blockPayload("button")];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        label: { default: "" },
        color: { default: null },
        actions: { default: [] },
      },
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [
        {
          tag: `div.${EditorStyleHelper.button}`,
          getAttrs: (dom: HTMLElement) => {
            const attrs = parseButtonAttrs(dom.getAttribute("data-button"));
            return dom.getAttribute("data-button-origin") === origin
              ? { ...attrs }
              : { ...attrs, actions: [] };
          },
        },
      ],
      toDOM: (node) => {
        const attrs = sanitizeButtonAttrs(node.attrs);
        return [
          "div",
          {
            class: EditorStyleHelper.button,
            "data-button": JSON.stringify(attrs),
            "data-button-origin": origin,
          },
          ["span", {}, attrs.label],
        ];
      },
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
            type.create({ ...sanitizeButtonAttrs(undefined) })
          )
          .scrollIntoView()
      );
      return true;
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write(
      `[[button ${JSON.stringify(sanitizeButtonAttrs(node.attrs))}]]`
    );
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      node: "button",
      getAttrs: (token: Token) => ({
        ...parseButtonAttrs(token.attrGet("payload")),
      }),
    };
  }
}
