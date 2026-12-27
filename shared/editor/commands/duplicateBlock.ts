import type { Node as ProsemirrorNode } from "prosemirror-model";
import { Fragment } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import { NodeSelection, Selection } from "prosemirror-state";
import { v4 as uuidv4 } from "uuid";

/** Marks that identify one place in the document, so a copy must not have them. */
const uniqueMarks = new Set(["block_anchor", "comment"]);

/** Nodes with an `id` attribute that must differ between two nodes. */
const nodesWithId = new Set(["container_toggle", "mention"]);

/**
 * Nodes that are one block to the user together with their first text block,
 * such as a list item and its text.
 */
const wrappers = new Set(["list_item", "checkbox_item", "container_toggle"]);

interface BlockRange {
  /** The block. */
  node: ProsemirrorNode;
  /** The position before the block. */
  pos: number;
}

/** Marks of a suggestion, whose id must differ between two suggestions. */
const suggestionMarks = new Set(["insertion", "deletion"]);

/**
 * Copy a node so that the copy can live in the same document: marks and ids
 * that must be unique are removed or replaced. Suggestions in the copy get
 * new ids, so that resolving one does not resolve the original.
 *
 * @param node the node to copy.
 * @param ids the new ids of the suggestions copied so far, by their old id.
 * @returns the copy.
 */
export function copyForDuplicate(
  node: ProsemirrorNode,
  ids = new Map<string, string>()
): ProsemirrorNode {
  const marks = node.marks
    .filter((mark) => !uniqueMarks.has(mark.type.name))
    .map((mark) => {
      if (!suggestionMarks.has(mark.type.name)) {
        return mark;
      }
      const id = ids.get(mark.attrs.id) ?? uuidv4();
      ids.set(mark.attrs.id, id);
      return mark.type.create({ ...mark.attrs, id });
    });

  if (node.isText) {
    return node.mark(marks);
  }

  const children: ProsemirrorNode[] = [];
  node.forEach((child) => children.push(copyForDuplicate(child, ids)));

  return node.type.create(
    nodesWithId.has(node.type.name)
      ? { ...node.attrs, id: uuidv4() }
      : node.attrs,
    Fragment.fromArray(children),
    marks
  );
}

/**
 * Find the block that the selection is in: the selected node, or the text
 * block of the cursor together with the list item or toggle that it heads.
 *
 * @param state the editor state.
 * @returns the block and its position, or undefined if there is none.
 */
function selectedBlock(state: EditorState): BlockRange | undefined {
  const { selection } = state;

  if (selection instanceof NodeSelection) {
    return selection.node.isBlock
      ? { node: selection.node, pos: selection.from }
      : undefined;
  }

  const { $from } = selection;
  let depth = $from.depth;
  if (depth === 0 || !$from.parent.isTextblock) {
    return undefined;
  }

  while (
    depth > 1 &&
    $from.index(depth - 1) === 0 &&
    wrappers.has($from.node(depth - 1).type.name)
  ) {
    depth--;
  }

  return { node: $from.node(depth), pos: $from.before(depth) };
}

/**
 * A command that inserts a copy of the current block below it and moves the
 * cursor into the copy.
 *
 * @returns the command.
 */
export function duplicateBlock(): Command {
  return (state, dispatch) => {
    const block = selectedBlock(state);
    if (!block) {
      return false;
    }

    const $pos = state.doc.resolve(block.pos);
    const index = $pos.index() + 1;
    if (!$pos.parent.canReplaceWith(index, index, block.node.type)) {
      return false;
    }
    if (!dispatch) {
      return true;
    }

    const insertAt = block.pos + block.node.nodeSize;
    const tr = state.tr.insert(insertAt, copyForDuplicate(block.node));
    const selection =
      state.selection instanceof NodeSelection
        ? NodeSelection.create(tr.doc, insertAt)
        : Selection.near(tr.doc.resolve(insertAt + 1));

    dispatch(tr.setSelection(selection).scrollIntoView());
    return true;
  };
}

/**
 * A command that deletes the current block: the selected node, or the text
 * block of the cursor together with the list item or toggle that it heads.
 *
 * @returns the command.
 */
export function deleteBlock(): Command {
  return (state, dispatch) => {
    const block = selectedBlock(state);
    if (!block) {
      return false;
    }
    if (!dispatch) {
      return true;
    }

    const tr = state.tr.delete(block.pos, block.pos + block.node.nodeSize);
    dispatch(
      tr
        .setSelection(Selection.near(tr.doc.resolve(block.pos), -1))
        .scrollIntoView()
    );
    return true;
  };
}
