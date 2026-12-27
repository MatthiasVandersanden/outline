import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import BreadcrumbsComponent from "../components/Breadcrumbs";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockMarker from "../rules/blockMarker";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";
import Node from "./Node";

/**
 * A block that shows where the document is in its collection, as links to the
 * collection and the parent documents.
 */
export default class Breadcrumbs extends Node {
  get name() {
    return "breadcrumbs";
  }

  get rulePlugins() {
    return [blockMarker("breadcrumbs", "[[breadcrumbs]]")];
  }

  get schema(): NodeSpec {
    return {
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [{ tag: `nav.${EditorStyleHelper.breadcrumbs}` }],
      toDOM: () => ["nav", { class: EditorStyleHelper.breadcrumbs }],
    };
  }

  /** The stores are not available when exporting on the server. */
  get allowComponentInStaticHTML() {
    return false;
  }

  component = (props: ComponentProps) => (
    <BreadcrumbsComponent {...props} documentId={this.editor.props.id} />
  );

  commands({ type }: { type: NodeType }) {
    return (): Command => (state, dispatch) => {
      dispatch?.(state.tr.replaceSelectionWith(type.create()).scrollIntoView());
      return true;
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write("[[breadcrumbs]]");
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { node: "breadcrumbs" };
  }
}
