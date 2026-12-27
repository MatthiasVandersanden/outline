import type {
  Mark,
  MarkType,
  Node as ProsemirrorNode,
  Schema,
} from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import {
  AllSelection,
  PluginKey,
  Selection,
  TextSelection,
} from "prosemirror-state";
import { Mapping, ReplaceStep } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";
import { v4 as uuidv4 } from "uuid";
import type { ProsemirrorData } from "../../types";
import { Minute } from "../../utils/time";
import { isRemoteTransaction } from "./multiplayer";

/** The two kinds of suggested change. */
export enum SuggestionKind {
  /** Content that the author proposes to add. */
  Insertion = "insertion",
  /** Content that the author proposes to remove. */
  Deletion = "deletion",
}

/** The attributes of an insertion or deletion mark. */
export interface SuggestionAttrs {
  /** The id shared by all parts of one suggestion. */
  id: string;
  /** The id of the user who made the suggestion, if known. */
  userId: string | null;
  /** When the suggestion was made as an ISO date, if known. */
  createdAt: string | null;
}

/** One continuous piece of marked content that belongs to a suggestion. */
export interface SuggestionRange {
  /** The start position in the document. */
  from: number;
  /** The end position in the document. */
  to: number;
  /** Whether the content is suggested to be added or removed. */
  kind: SuggestionKind;
}

/** A suggested change, which can consist of insertions and deletions. */
export interface Suggestion extends SuggestionAttrs {
  /** The pieces of the suggestion in document order. */
  ranges: SuggestionRange[];
}

/** Who makes the suggestions that are recorded, and when. */
export interface SuggestionAuthor {
  /** The id of the user. */
  userId: string;
  /** The current time. */
  now: Date;
}

/** Whether a suggestion is applied to the document or discarded. */
export type SuggestionResolution = "accept" | "reject";

/** The metadata that a transaction can carry for the suggestions plugin. */
interface SuggestionsMeta {
  /** Whether the changes of the transaction are not recorded as suggestions. */
  skip: boolean;
}

/** The pattern that the id of a suggestion must match. */
export const suggestionIdPattern = /^[A-Za-z0-9-]{1,64}$/;

/** The key of the suggestions plugin, also used for transaction metadata. */
export const suggestionsKey = new PluginKey("suggestions");

/**
 * How long after a suggestion was started a change next to it by the same
 * author still becomes part of that suggestion.
 */
const mergeWindow = 5 * Minute.ms;

/** The meta key that prosemirror-history sets on undo and redo. */
const historyMeta = "history$";

interface InlineRange {
  from: number;
  to: number;
  node: ProsemirrorNode;
  parent: ProsemirrorNode;
}

interface MarkTypes {
  insertion: MarkType;
  deletion: MarkType;
}

interface Change {
  step: Step;
  before: ProsemirrorNode;
  tracked: boolean;
}

/**
 * Mark a transaction so that its changes are applied directly and not recorded
 * as suggestions.
 *
 * @param tr the transaction.
 * @returns the same transaction.
 */
export function skipSuggestions(tr: Transaction): Transaction {
  const meta: SuggestionsMeta = { skip: true };
  return tr.setMeta(suggestionsKey, meta);
}

/**
 * Read the attributes of a suggestion mark from untrusted values.
 *
 * @param id the id of the suggestion.
 * @param userId the id of the author.
 * @param createdAt when the suggestion was made.
 * @returns the attributes, or undefined if the id is not valid.
 */
export function parseSuggestionAttrs(
  id: string | null | undefined,
  userId: string | null | undefined,
  createdAt: string | null | undefined
): SuggestionAttrs | undefined {
  if (!id || !suggestionIdPattern.test(id)) {
    return undefined;
  }
  return {
    id,
    userId: userId && suggestionIdPattern.test(userId) ? userId : null,
    createdAt:
      createdAt && !Number.isNaN(Date.parse(createdAt)) ? createdAt : null,
  };
}

/**
 * Find all suggestions in a document.
 *
 * @param doc the document.
 * @returns the suggestions in the order in which they first appear.
 */
export function findSuggestions(doc: ProsemirrorNode): Suggestion[] {
  const types = markTypes(doc.type.schema);
  if (!types) {
    return [];
  }

  const byId = new Map<string, Suggestion>();
  doc.descendants((node, pos) => {
    if (!node.isInline) {
      return true;
    }
    for (const mark of node.marks) {
      const kind = kindOf(mark, types);
      if (!kind) {
        continue;
      }
      const suggestion: Suggestion = byId.get(mark.attrs.id) ?? {
        id: mark.attrs.id,
        userId: mark.attrs.userId,
        createdAt: mark.attrs.createdAt,
        ranges: [],
      };
      byId.set(suggestion.id, suggestion);

      const last = suggestion.ranges[suggestion.ranges.length - 1];
      if (last && last.kind === kind && last.to === pos) {
        last.to = pos + node.nodeSize;
      } else {
        suggestion.ranges.push({ from: pos, to: pos + node.nodeSize, kind });
      }
    }
    return false;
  });

  return Array.from(byId.values());
}

/**
 * Remove the suggestions from a document in JSON form, as if all of them were
 * rejected. Used where only the agreed content may be shown, such as on a
 * public share.
 *
 * @param data the document or a node of it.
 * @returns a copy without suggested insertions and without deletion marks.
 */
export function removeSuggestions(data: ProsemirrorData): ProsemirrorData {
  const marks = data.marks?.filter(
    (mark) => mark.type !== SuggestionKind.Deletion
  );
  const content = data.content
    ?.filter(
      (child) =>
        !child.marks?.some((mark) => mark.type === SuggestionKind.Insertion)
    )
    .map(removeSuggestions);

  return {
    type: data.type,
    ...(data.attrs ? { attrs: data.attrs } : {}),
    ...(data.text === undefined ? {} : { text: data.text }),
    ...(marks?.length ? { marks } : {}),
    ...(content ? { content } : {}),
  };
}

/**
 * Check whether a document has any suggestion, without listing them.
 *
 * @param doc the document.
 * @returns true if the document has at least one suggestion.
 */
export function hasSuggestions(doc: ProsemirrorNode): boolean {
  const types = markTypes(doc.type.schema);
  if (!types) {
    return false;
  }

  const contains = (node: ProsemirrorNode): boolean => {
    if (node.isInline) {
      return node.marks.some((mark) => kindOf(mark, types));
    }
    for (let index = 0; index < node.childCount; index++) {
      if (contains(node.child(index))) {
        return true;
      }
    }
    return false;
  };

  return contains(doc);
}

/**
 * Find the id of the suggestion that touches a position.
 *
 * @param doc the document.
 * @param pos the position.
 * @returns the id, or undefined if no suggestion touches the position.
 */
export function suggestionIdAt(
  doc: ProsemirrorNode,
  pos: number
): string | undefined {
  const types = markTypes(doc.type.schema);
  if (!types || pos < 0 || pos > doc.content.size) {
    return undefined;
  }
  const $pos = doc.resolve(pos);
  const marks = [
    ...($pos.nodeAfter?.marks ?? []),
    ...($pos.nodeBefore?.marks ?? []),
  ];
  return marks.find((mark) => kindOf(mark, types))?.attrs.id;
}

/**
 * Build a transaction that accepts or rejects suggestions. Accepting keeps
 * suggested insertions and removes suggested deletions; rejecting does the
 * opposite.
 *
 * @param state the editor state.
 * @param resolution whether to accept or reject.
 * @param id the id of the suggestion to resolve, all suggestions if omitted.
 * @returns the transaction, or undefined if there is nothing to resolve.
 */
export function resolveSuggestions(
  state: EditorState,
  resolution: SuggestionResolution,
  id?: string
): Transaction | undefined {
  const types = markTypes(state.schema);
  if (!types) {
    return undefined;
  }

  const removedKind =
    resolution === "accept"
      ? SuggestionKind.Deletion
      : SuggestionKind.Insertion;
  const suggestions = findSuggestions(state.doc).filter(
    (suggestion) => !id || suggestion.id === id
  );
  const ranges = suggestions
    .flatMap((suggestion) => mergeRemovals(state.doc, suggestion, removedKind))
    .sort((a, b) => b.from - a.from);

  if (!ranges.length) {
    return undefined;
  }

  // Working from the end of the document keeps earlier positions valid.
  const tr = state.tr;
  for (const range of ranges) {
    if (range.kind === removedKind) {
      removeRange(tr, range, types[removedKind]);
    } else {
      tr.removeMark(range.from, range.to, types[range.kind]);
    }
  }

  return skipSuggestions(tr);
}

/**
 * Record the changes of transactions as suggestions: content that was inserted
 * is marked as an insertion, and content that was deleted is put back and
 * marked as a deletion. Text that the author suggested to insert is really
 * deleted when the author removes it again.
 *
 * Only changes to inline content can be recorded. Changes to formatting, such
 * as making text bold, are applied directly. So are changes to the structure of
 * the document, such as splitting or joining blocks, changing the type of a
 * block, indenting a list item, editing a table or removing a block that is
 * selected as a whole, and everything in blocks that do not allow marks, such
 * as code blocks. Moving content by drag and drop is also applied directly.
 *
 * @param transactions the transactions that were applied.
 * @param oldState the state before the transactions.
 * @param newState the state after the transactions.
 * @param author who makes the suggestions.
 * @returns a transaction to apply after the others, or undefined if there is
 * nothing to record.
 */
export function trackChanges(
  transactions: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState,
  author: SuggestionAuthor
): Transaction | undefined {
  const types = markTypes(newState.schema);
  if (!types) {
    return undefined;
  }

  const changes = collectChanges(transactions, oldState, newState);
  if (!changes.some((change) => change.tracked)) {
    return undefined;
  }

  const tr = newState.tr;
  let cursor: { pos: number; steps: number } | undefined;

  changes.forEach((change, index) => {
    const { step } = change;
    if (!change.tracked || !(step instanceof ReplaceStep)) {
      return;
    }

    const rest = new Mapping(
      changes.slice(index + 1).map((later) => later.step.getMap())
    );
    const toCurrent = (pos: number, assoc: number) =>
      tr.mapping.map(rest.map(pos, assoc), assoc);

    if (step.to > step.from) {
      const at = toCurrent(step.from, -1);
      const restored = restoreDeleted(
        tr,
        at,
        change.before,
        step.from,
        step.to,
        types,
        author
      );

      // After a backspace the cursor belongs in front of the text that was
      // put back, so that the next backspace continues to the left.
      if (
        restored &&
        step.slice.size === 0 &&
        index === 0 &&
        oldState.selection.head === step.to
      ) {
        cursor = { pos: at, steps: tr.steps.length };
      }
    }

    if (step.slice.size > 0) {
      markInserted(
        tr,
        toCurrent(step.from, 1),
        toCurrent(step.from + step.slice.size, -1),
        types,
        author
      );
    }
  });

  if (!tr.docChanged) {
    return undefined;
  }

  if (cursor) {
    const pos = tr.mapping.slice(cursor.steps).map(cursor.pos, -1);
    tr.setSelection(selectionAt(tr.doc, pos));
  }

  return skipSuggestions(tr);
}

function markTypes(schema: Schema): MarkTypes | undefined {
  const { insertion, deletion } = schema.marks;
  return insertion && deletion ? { insertion, deletion } : undefined;
}

function kindOf(mark: Mark, types: MarkTypes): SuggestionKind | undefined {
  if (mark.type === types.insertion) {
    return SuggestionKind.Insertion;
  }
  if (mark.type === types.deletion) {
    return SuggestionKind.Deletion;
  }
  return undefined;
}

function isOwnInsertion(
  node: ProsemirrorNode,
  types: MarkTypes,
  author: SuggestionAuthor
): boolean {
  return node.marks.some(
    (mark) =>
      mark.type === types.insertion && mark.attrs.userId === author.userId
  );
}

function inlineRanges(
  doc: ProsemirrorNode,
  from: number,
  to: number
): InlineRange[] {
  const ranges: InlineRange[] = [];
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!node.isInline || !parent) {
      return true;
    }
    ranges.push({
      from: Math.max(pos, from),
      to: Math.min(pos + node.nodeSize, to),
      node,
      parent,
    });
    return false;
  });
  return ranges;
}

/**
 * Whether a deletion removed inline content that can be put back and marked.
 */
function hasRestorableContent(
  doc: ProsemirrorNode,
  from: number,
  to: number,
  types: MarkTypes,
  author: SuggestionAuthor
): boolean {
  return inlineRanges(doc, from, to).some(
    (range) =>
      range.parent.type.allowsMarkType(types.deletion) &&
      !isOwnInsertion(range.node, types, author)
  );
}

/**
 * Whether a deletion was made by the user editing text: it either stays
 * within one block of text, or it removes or replaces the selected text.
 * Other deletions that remove text are made by commands that rebuild part of
 * the document, such as sorting a table.
 */
function isTextEdit(
  before: ProsemirrorNode,
  from: number,
  to: number,
  selection: Selection,
  prior: Mapping
): boolean {
  const $from = before.resolve(from);
  if ($from.parent.inlineContent && $from.sameParent(before.resolve(to))) {
    return true;
  }
  if (
    selection.empty ||
    !(selection instanceof TextSelection || selection instanceof AllSelection)
  ) {
    return false;
  }
  return (
    prior.map(selection.from, -1) <= from && to <= prior.map(selection.to, 1)
  );
}

function isTrackedTransaction(tr: Transaction, state: EditorState): boolean {
  const meta: SuggestionsMeta | undefined = tr.getMeta(suggestionsKey);
  return (
    tr.docChanged &&
    !meta?.skip &&
    !isRemoteTransaction(tr, state) &&
    !tr.getMeta(historyMeta) &&
    !tr.getMeta("appendedTransaction") &&
    tr.getMeta("addToHistory") !== false &&
    tr.getMeta("uiEvent") !== "drop"
  );
}

/**
 * List the steps of the transactions with the document that each applies to,
 * and decide which are recorded. A transaction is recorded as a whole or not
 * at all, so that a command that moves or rebuilds content is never recorded
 * as only an insertion.
 */
function collectChanges(
  transactions: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState
): Change[] {
  const changes: Change[] = [];
  const prior = new Mapping();

  for (const tr of transactions) {
    const first = changes.length;
    let tracked = isTrackedTransaction(tr, newState);

    tr.steps.forEach((step, index) => {
      const before = tr.docs[index];
      if (tracked && step instanceof ReplaceStep && step.to > step.from) {
        const removesText = inlineRanges(before, step.from, step.to).length > 0;
        if (
          removesText &&
          !isTextEdit(before, step.from, step.to, oldState.selection, prior)
        ) {
          tracked = false;
        }
      }
      changes.push({ step, before, tracked: false });
      prior.appendMap(step.getMap());
    });

    for (let index = first; index < changes.length; index++) {
      changes[index].tracked =
        tracked && changes[index].step instanceof ReplaceStep;
    }
  }

  return changes;
}

/**
 * Put deleted content back into the document and mark it as a deletion.
 *
 * @returns whether content was put back.
 */
function restoreDeleted(
  tr: Transaction,
  at: number,
  before: ProsemirrorNode,
  from: number,
  to: number,
  types: MarkTypes,
  author: SuggestionAuthor
): boolean {
  if (!hasRestorableContent(before, from, to, types, author)) {
    return false;
  }

  const slice = before.slice(from, to);
  if (tr.maybeStep(new ReplaceStep(at, at, slice)).failed) {
    return false;
  }

  const end = at + slice.size;
  const ranges = inlineRanges(tr.doc, at, end);
  const kept = ranges.filter(
    (range) =>
      range.parent.type.allowsMarkType(types.deletion) &&
      !isOwnInsertion(range.node, types, author)
  );
  const mark = createMark(tr.doc, at, end, types, types.deletion, author);

  for (const range of kept) {
    if (!types.deletion.isInSet(range.node.marks)) {
      tr.addMark(range.from, range.to, mark);
    }
  }

  // What cannot be marked, and what the author only suggested, stays deleted.
  ranges
    .filter((range) => !kept.includes(range))
    .reverse()
    .forEach((range) => tr.delete(range.from, range.to));

  return true;
}

function markInserted(
  tr: Transaction,
  from: number,
  to: number,
  types: MarkTypes,
  author: SuggestionAuthor
) {
  if (from >= to) {
    return;
  }

  // Text typed inside a suggestion, or pasted from one, starts out with the
  // marks of that suggestion.
  tr.removeMark(from, to, types.insertion);
  tr.removeMark(from, to, types.deletion);
  tr.addMark(
    from,
    to,
    createMark(tr.doc, from, to, types, types.insertion, author)
  );
}

/**
 * Create the mark for a new piece of a suggestion. A change right next to a
 * recent suggestion of the same author continues that suggestion, so that
 * typing extends an insertion and replacing text is one suggestion.
 */
function createMark(
  doc: ProsemirrorNode,
  from: number,
  to: number,
  types: MarkTypes,
  type: MarkType,
  author: SuggestionAuthor
): Mark {
  const neighbors = [
    ...(doc.resolve(from).nodeBefore?.marks ?? []),
    ...(doc.resolve(to).nodeAfter?.marks ?? []),
  ];
  const recent = neighbors.find(
    (mark) =>
      kindOf(mark, types) &&
      mark.attrs.userId === author.userId &&
      mark.attrs.createdAt &&
      Math.abs(author.now.getTime() - Date.parse(mark.attrs.createdAt)) <=
        mergeWindow
  );
  const attrs: SuggestionAttrs = recent
    ? {
        id: recent.attrs.id,
        userId: author.userId,
        createdAt: recent.attrs.createdAt,
      }
    : {
        id: uuidv4(),
        userId: author.userId,
        createdAt: author.now.toISOString(),
      };

  return type.create(attrs);
}

function selectionAt(doc: ProsemirrorNode, pos: number): Selection {
  const $pos = doc.resolve(pos);
  return $pos.parent.inlineContent
    ? TextSelection.create(doc, pos)
    : Selection.near($pos, -1);
}

/**
 * List the ranges of a suggestion for resolving it. Pieces to remove that are
 * separated only by block boundaries are combined, so that removing them joins
 * the blocks like the original deletion did.
 */
function mergeRemovals(
  doc: ProsemirrorNode,
  suggestion: Suggestion,
  removedKind: SuggestionKind
): SuggestionRange[] {
  const merged: SuggestionRange[] = [];
  for (const range of suggestion.ranges) {
    const last = merged[merged.length - 1];
    if (
      last &&
      removedKind === SuggestionKind.Deletion &&
      range.kind === removedKind &&
      last.kind === removedKind &&
      inlineRanges(doc, last.to, range.from).length === 0
    ) {
      last.to = range.to;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function removeRange(tr: Transaction, range: SuggestionRange, type: MarkType) {
  const steps = tr.steps.length;
  try {
    tr.delete(range.from, range.to);
  } catch {
    // Handled below, the transaction is unchanged.
  }
  if (tr.steps.length > steps) {
    return;
  }

  // The blocks around the range cannot be joined, so only the marked content
  // is removed from each block.
  inlineRanges(tr.doc, range.from, range.to)
    .filter((inline) => type.isInSet(inline.node.marks))
    .reverse()
    .forEach((inline) => tr.delete(inline.from, inline.to));
}
