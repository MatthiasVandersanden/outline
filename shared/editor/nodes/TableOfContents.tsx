import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import type { Heading } from "../../utils/ProsemirrorHelper";
import { ProsemirrorHelper } from "../../utils/ProsemirrorHelper";
import TableOfContentsComponent from "../components/TableOfContents";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import blockMarker from "../rules/blockMarker";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";
import Node from "./Node";

const emptyHeadings: Heading[] = [];

/**
 * A block that lists the headings of the document it is in, and links to them.
 */
export default class TableOfContents extends Node {
  get name() {
    return "table_of_contents";
  }

  get rulePlugins() {
    return [blockMarker("table_of_contents", "[[toc]]")];
  }

  get schema(): NodeSpec {
    return {
      group: "block",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [{ tag: `nav.${EditorStyleHelper.tableOfContents}` }],
      toDOM: () => ["nav", { class: EditorStyleHelper.tableOfContents }],
    };
  }

  get plugins() {
    return [
      new Plugin({
        view: () => ({
          update: (view, prevState) => {
            if (view.state.doc !== prevState.doc) {
              this.refresh(view.state.doc);
            }
          },
        }),
      }),
    ];
  }

  /**
   * Subscribe to changes of the headings in the document.
   *
   * @param listener called when the headings change.
   * @returns a function that removes the subscription.
   */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Get the headings of a document. The same array is returned until the
   * headings change, so that it can be used as an external store snapshot.
   *
   * @param doc the document to read headings from.
   * @returns the headings, without those inside tables.
   */
  getHeadings = (doc: ProsemirrorNode) => {
    if (this.headingsDoc !== doc) {
      this.refresh(doc);
    }
    return this.headings;
  };

  component = (props: ComponentProps) => (
    <TableOfContentsComponent
      {...props}
      subscribe={this.subscribe}
      getHeadings={this.getHeadings}
    />
  );

  commands({ type }: { type: NodeType }) {
    return (): Command => (state, dispatch) => {
      dispatch?.(state.tr.replaceSelectionWith(type.create()).scrollIntoView());
      return true;
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write("\n");
    state.write("[[toc]]");
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { node: "table_of_contents" };
  }

  private listeners = new Set<() => void>();

  private headings: Heading[] = emptyHeadings;

  private headingsDoc: ProsemirrorNode | undefined;

  private refresh(doc: ProsemirrorNode) {
    this.headingsDoc = doc;
    const next = ProsemirrorHelper.getHeadings(doc).filter(
      (heading) => !heading.inTable
    );
    const changed =
      next.length !== this.headings.length ||
      next.some((heading, index) => {
        const current = this.headings[index];
        return (
          heading.id !== current.id ||
          heading.title !== current.title ||
          heading.level !== current.level
        );
      });

    if (!changed) {
      return;
    }

    this.headings = next;
    this.listeners.forEach((listener) => listener());
  }
}
