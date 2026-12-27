import { t } from "i18next";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
  Schema,
} from "prosemirror-model";
import { Fragment } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { Plugin, TextSelection } from "prosemirror-state";
import { layoutFence } from "../lib/layout";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import layoutContainer from "../rules/layout";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Node from "./Node";
import { maxTabs } from "./Tab";
import { TabsView, syncTabsViews } from "./TabsView";

/**
 * A container of panels, of which one is displayed at a time.
 */
export default class Tabs extends Node {
  get name() {
    return "tabs";
  }

  get markdownToken() {
    return "container_tabs";
  }

  get rulePlugins() {
    return [layoutContainer("tabs")];
  }

  get schema(): NodeSpec {
    return {
      content: `tab{1,${maxTabs}}`,
      group: "block",
      defining: true,
      isolating: true,
      selectable: false,
      draggable: false,
      parseDOM: [{ tag: `div.${EditorStyleHelper.tabs}` }],
      toDOM: () => ["div", { class: EditorStyleHelper.tabs }, 0],
    };
  }

  get plugins() {
    return [
      new Plugin({
        props: {
          nodeViews: {
            [this.name]: (node, view, getPos) =>
              new TabsView(node, view, getPos),
          },
        },
        view: () => ({
          update: (view, prevState) => {
            if (!view.state.selection.eq(prevState.selection)) {
              syncTabsViews(view);
            }
          },
        }),
      }),
    ];
  }

  commands({ type, schema }: { type: NodeType; schema: Schema }) {
    return (attrs?: { count?: number }): Command =>
      (state, dispatch) => {
        const count = Math.min(Math.max(attrs?.count ?? 2, 1), maxTabs);
        const tabs = Array.from({ length: count }, (_, index) =>
          schema.nodes.tab.createAndFill({
            title: t("Tab {{ number }}", { number: index + 1 }),
          })
        ).filter((tab): tab is ProsemirrorNode => !!tab);
        const node = type.createChecked(null, Fragment.from(tabs));

        if (dispatch) {
          const tr = state.tr.replaceSelectionWith(node);

          // Place the cursor in the first tab.
          const start = tr.mapping.map(state.selection.from, -1);
          let cursor: number | undefined;
          tr.doc.nodesBetween(
            Math.max(0, start - 1),
            tr.doc.content.size,
            (child, pos) => {
              if (cursor === undefined && child.type === schema.nodes.tab) {
                cursor = pos + 2;
              }
              return cursor === undefined;
            }
          );
          if (cursor !== undefined) {
            tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)));
          }
          dispatch(tr.scrollIntoView());
        }
        return true;
      };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    const fence = layoutFence(node);
    state.write("\n");
    state.write(`${fence} tabs\n`);
    state.renderContent(node);
    state.ensureNewLine();
    state.write(fence);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { block: "tabs" };
  }
}
