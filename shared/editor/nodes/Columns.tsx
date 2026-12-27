import { t } from "i18next";
import { InsertRightIcon, TrashIcon } from "outline-icons";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
  Schema,
} from "prosemirror-model";
import { Fragment } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import { layoutFence } from "../lib/layout";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import { findParentNode } from "../queries/findParentNode";
import layoutContainer from "../rules/layout";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { SelectionToolbarMenuDescriptor } from "../types";
import Node from "./Node";

/** The most columns that a row can have. */
export const maxColumns = 5;

/**
 * A row of columns that are displayed side by side.
 */
export default class Columns extends Node {
  get name() {
    return "columns";
  }

  get markdownToken() {
    return "container_columns";
  }

  get rulePlugins() {
    return [layoutContainer("columns")];
  }

  get schema(): NodeSpec {
    return {
      content: `column{2,${maxColumns}}`,
      group: "block",
      defining: true,
      isolating: true,
      selectable: false,
      draggable: false,
      parseDOM: [{ tag: `div.${EditorStyleHelper.columns}` }],
      toDOM: (node) => [
        "div",
        {
          class: EditorStyleHelper.columns,
          "data-columns": String(node.childCount),
        },
        0,
      ],
    };
  }

  commands({ type, schema }: { type: NodeType; schema: Schema }) {
    return {
      columns:
        (attrs?: { count?: number }): Command =>
        (state, dispatch) => {
          const count = Math.min(Math.max(attrs?.count ?? 2, 2), maxColumns);
          const columns = Array.from({ length: count }, () =>
            schema.nodes.column.createAndFill()
          ).filter((column): column is ProsemirrorNode => !!column);
          const node = type.createChecked(null, Fragment.from(columns));

          if (dispatch) {
            const tr = state.tr.replaceSelectionWith(node);

            // Place the cursor in the first column.
            const start = tr.mapping.map(state.selection.from, -1);
            let cursor: number | undefined;
            tr.doc.nodesBetween(
              Math.max(0, start - 1),
              tr.doc.content.size,
              (child, pos) => {
                if (
                  cursor === undefined &&
                  child.type === schema.nodes.column
                ) {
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
        },

      addColumn: (): Command => (state, dispatch) => {
        const columns = findParentNode((node) => node.type === type)(
          state.selection
        );
        const column = findParentNode(
          (node) => node.type === schema.nodes.column
        )(state.selection);
        const created = schema.nodes.column.createAndFill();

        if (
          !columns ||
          !column ||
          !created ||
          columns.node.childCount >= maxColumns
        ) {
          return false;
        }

        if (dispatch) {
          const pos = column.pos + column.node.nodeSize;
          const tr = state.tr.insert(pos, created);
          dispatch(
            tr
              .setSelection(TextSelection.near(tr.doc.resolve(pos + 2)))
              .scrollIntoView()
          );
        }
        return true;
      },

      removeColumn: (): Command => (state, dispatch) => {
        const columns = findParentNode((node) => node.type === type)(
          state.selection
        );
        const column = findParentNode(
          (node) => node.type === schema.nodes.column
        )(state.selection);

        if (!columns || !column) {
          return false;
        }

        if (dispatch) {
          const { tr } = state;

          if (columns.node.childCount > 2) {
            tr.delete(column.pos, column.pos + column.node.nodeSize);
          } else {
            // A single column is not a layout, so the content of the column
            // that remains replaces the row.
            let remaining = Fragment.empty;
            columns.node.forEach((child, offset) => {
              if (columns.pos + 1 + offset !== column.pos) {
                remaining = remaining.append(child.content);
              }
            });
            tr.replaceWith(
              columns.pos,
              columns.pos + columns.node.nodeSize,
              remaining
            );
          }

          dispatch(
            tr
              .setSelection(
                TextSelection.near(
                  tr.doc.resolve(Math.min(column.pos, tr.doc.content.size))
                )
              )
              .scrollIntoView()
          );
        }
        return true;
      },
    };
  }

  selectionToolbarMenus(): SelectionToolbarMenuDescriptor[] {
    return [
      {
        priority: 15,
        align: "end",
        sticky: true,
        matches: (ctx) =>
          ctx.isEmpty &&
          !ctx.readOnly &&
          !ctx.isInNotice &&
          !ctx.isInCode &&
          !!findParentNode((node) => node.type.name === this.name)(
            ctx.selection
          ),
        getItems: (ctx) => {
          const columns = findParentNode(
            (node) => node.type.name === this.name
          )(ctx.selection);

          return [
            {
              name: "addColumn",
              tooltip: t("Add column"),
              icon: <InsertRightIcon />,
              disabled: (columns?.node.childCount ?? 0) >= maxColumns,
            },
            {
              name: "removeColumn",
              tooltip: t("Delete column"),
              icon: <TrashIcon />,
              dangerous: true,
            },
          ];
        },
      },
    ];
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    const fence = layoutFence(node);
    state.write("\n");
    state.write(`${fence} columns\n`);
    state.renderContent(node);
    state.ensureNewLine();
    state.write(fence);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { block: "columns" };
  }
}
