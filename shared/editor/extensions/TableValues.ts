import type { Node as ProsemirrorNode } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { TableMap } from "prosemirror-tables";
import type { EditorView } from "prosemirror-view";
import { Decoration, DecorationSet } from "prosemirror-view";
import Extension from "../lib/Extension";
import {
  ColumnFormat,
  evaluateGrid,
  formatFormulaResult,
  isCellDate,
  isCheckedText,
  isFormula,
  parseCellNumber,
} from "../lib/formula";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";

/** Tables with more cells than this do not get formulas or column types. */
const maxCells = 5000;

const isCell = (node: ProsemirrorNode) =>
  node.type.spec.tableRole === "cell" ||
  node.type.spec.tableRole === "header_cell";

/**
 * Find the cell that contains the selection, if the selection is a cursor
 * or a text range inside one cell.
 *
 * @param state the editor state.
 * @returns the position before the cell, or -1.
 */
function editedCellPos(state: EditorState): number {
  const { $from, $to } = state.selection;
  if (!(state.selection instanceof TextSelection)) {
    return -1;
  }
  for (let depth = $from.depth; depth > 0; depth--) {
    if (isCell($from.node(depth))) {
      const pos = $from.before(depth);
      return $to.pos <= pos + $from.node(depth).nodeSize ? pos : -1;
    }
  }
  return -1;
}

/**
 * Create the checkbox shown in a cell of a checkbox column.
 *
 * @param view the editor view.
 * @param getPos returns the position of the widget, at the start of the cell.
 * @param checked whether the cell is checked.
 * @returns the checkbox element.
 */
function checkboxWidget(
  view: EditorView,
  getPos: () => number | undefined,
  checked: boolean
): HTMLElement {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.disabled = !view.editable;
  input.className = EditorStyleHelper.tableCheckbox;
  input.contentEditable = "false";
  input.addEventListener("mousedown", (event) => event.preventDefault());
  input.addEventListener("click", (event) => {
    event.preventDefault();
    const pos = getPos();
    if (pos === undefined || !view.editable) {
      return;
    }

    // The widget sits just inside the cell, before its first block.
    const cell = view.state.doc.resolve(pos).parent;
    if (!isCell(cell)) {
      return;
    }
    const { schema } = view.state;
    const paragraph = schema.nodes.paragraph.create(
      null,
      checked ? undefined : schema.text("true")
    );
    view.dispatch(
      view.state.tr.replaceWith(pos, pos + cell.content.size, paragraph)
    );
  });
  return input;
}

/**
 * Build the decorations of every table: the results of formulas, and the
 * presentation of the cells in typed columns.
 *
 * @param state the editor state.
 * @param view the editor view, once there is one.
 * @returns the decorations.
 */
function buildDecorations(state: EditorState): DecorationSet {
  const decorations: Decoration[] = [];
  const editing = editedCellPos(state);

  state.doc.descendants((table, tablePos) => {
    if (table.type.spec.tableRole !== "table") {
      return true;
    }

    const map = TableMap.get(table);
    if (map.width * map.height > maxCells) {
      return false;
    }

    // The text of each cell by row and column; a merged cell gives its text
    // to its first position only, so that ranges do not count it twice.
    const start = tablePos + 1;
    const seen = new Set<number>();
    const grid: string[][] = [];
    const cellAt: (number | undefined)[][] = [];
    for (let row = 0; row < map.height; row++) {
      grid.push([]);
      cellAt.push([]);
      for (let col = 0; col < map.width; col++) {
        const offset = map.map[row * map.width + col];
        const isFirst = !seen.has(offset);
        seen.add(offset);
        const cell = isFirst ? table.nodeAt(offset) : null;
        grid[row].push(cell ? cell.textContent.trim() : "");
        cellAt[row].push(cell ? offset : undefined);
      }
    }

    // The first cell of a column holds the type of the column.
    const formats = grid[0].map((_, col) => {
      const offset = cellAt[0][col];
      const format: unknown =
        offset === undefined ? null : table.nodeAt(offset)?.attrs.format;
      return Object.values(ColumnFormat).find((item) => item === format);
    });
    const hasFormula = grid.some((cells) => cells.some(isFormula));
    if (!hasFormula && !formats.some(Boolean)) {
      return false;
    }

    const results = hasFormula ? evaluateGrid(grid) : undefined;

    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        const offset = cellAt[row][col];
        if (offset === undefined) {
          continue;
        }
        const cell = table.nodeAt(offset);
        if (!cell) {
          continue;
        }

        const pos = start + offset;
        const text = grid[row][col];
        const format = formats[col];
        const classes: string[] = [];
        const attrs: Record<string, string> = {};
        const result = results?.get(`${row}:${col}`);

        if (result !== undefined) {
          classes.push(EditorStyleHelper.tableFormula);
          if (typeof result !== "number") {
            classes.push(EditorStyleHelper.tableCellInvalid);
          }
          if (pos === editing) {
            classes.push(EditorStyleHelper.tableFormulaEditing);
          }
          attrs["data-result"] = formatFormulaResult(result);
        }

        // The first row names the column, so it keeps its own look.
        if (format && row > 0) {
          if (format === ColumnFormat.Checkbox) {
            classes.push(EditorStyleHelper.tableCellCheckbox);
            const checked = isCheckedText(text);
            decorations.push(
              Decoration.widget(
                pos + 1,
                (view, getPos) => checkboxWidget(view, getPos, checked),
                { side: -1, key: `checkbox-${checked}`, ignoreSelection: true }
              )
            );
          } else {
            classes.push(
              format === ColumnFormat.Number
                ? EditorStyleHelper.tableCellNumber
                : EditorStyleHelper.tableCellDate
            );
            const isValid =
              !text ||
              result !== undefined ||
              (format === ColumnFormat.Number
                ? parseCellNumber(text) !== null
                : isCellDate(text));
            if (!isValid) {
              classes.push(EditorStyleHelper.tableCellInvalid);
            }
          }
        }

        if (classes.length) {
          decorations.push(
            Decoration.node(pos, pos + cell.nodeSize, {
              ...attrs,
              class: classes.join(" "),
            })
          );
        }
      }
    }
    return false;
  });

  return DecorationSet.create(state.doc, decorations);
}

/**
 * Adds spreadsheet behavior to tables. A cell whose text starts with `=`
 * shows the result of the formula unless the cursor is in it. A column with
 * a type shows its cells as numbers, dates or checkboxes, and marks the
 * cells whose text does not fit the type.
 */
export default class TableValues extends Extension {
  get name() {
    return "table-values";
  }

  get plugins() {
    const key = new PluginKey<DecorationSet>("table-values");

    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => buildDecorations(state),
          apply: (tr, value, oldState, newState) => {
            if (!tr.docChanged && !tr.selectionSet) {
              return value;
            }

            // A cursor that stays in the same cell or outside any cell
            // changes nothing when the document did not change.
            if (
              !tr.docChanged &&
              editedCellPos(oldState) === editedCellPos(newState)
            ) {
              return value;
            }
            return buildDecorations(newState);
          },
        },
        props: {
          decorations: (state) => key.getState(state),

          // The text of a formula is hidden, so a click in its cell would
          // not find a place for the cursor.
          handleClickOn: (view, _pos, node, nodePos, event, direct) => {
            if (
              !direct ||
              !view.editable ||
              !isCell(node) ||
              !isFormula(node.textContent.trim()) ||
              event.shiftKey ||
              event.ctrlKey ||
              event.metaKey
            ) {
              return false;
            }
            if (editedCellPos(view.state) === nodePos) {
              return false;
            }

            const end = nodePos + node.nodeSize - 1;
            view.dispatch(
              view.state.tr.setSelection(
                TextSelection.near(view.state.doc.resolve(end), -1)
              )
            );
            return true;
          },
        },
      }),
    ];
  }
}
