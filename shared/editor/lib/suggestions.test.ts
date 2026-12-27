import type { Node as ProsemirrorNode } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import { parser, schema, serializer } from "../../test/editor";
import {
  findSuggestions,
  hasSuggestions,
  removeSuggestions,
  resolveSuggestions,
  skipSuggestions,
  suggestionIdAt,
  SuggestionKind,
  trackChanges,
} from "./suggestions";

const { nodes, marks } = schema;

const ada = "c79eb4fb-1696-4c1c-ab7b-4245f06c8447";
const bob = "0d5a0c7e-5a44-4d53-8f0b-0a3f5f2f6f11";
const start = new Date("2026-12-27T10:00:00.000Z");

const paragraph = (...content: (ProsemirrorNode | string)[]) =>
  nodes.paragraph.create(
    null,
    content.map((item) => (typeof item === "string" ? schema.text(item) : item))
  );

const doc = (...content: ProsemirrorNode[]) => nodes.doc.create(null, content);

/** Creates a state in which the given user suggests at the given time. */
function suggestingState(
  content: ProsemirrorNode,
  userId = ada,
  now = () => start
) {
  return EditorState.create({
    doc: content,
    plugins: [
      new Plugin({
        appendTransaction: (transactions, oldState, newState) =>
          trackChanges(transactions, oldState, newState, {
            userId,
            now: now(),
          }) ?? null,
      }),
    ],
  });
}

const apply = (state: EditorState, tr: Transaction) =>
  state.applyTransaction(tr).state;

const cursor = (state: EditorState, pos: number) =>
  apply(state, state.tr.setSelection(TextSelection.create(state.doc, pos)));

const select = (state: EditorState, from: number, to: number) =>
  apply(
    state,
    state.tr.setSelection(TextSelection.create(state.doc, from, to))
  );

/** Describes the inline content of a document as text with kind prefixes. */
function describeDoc(node: ProsemirrorNode) {
  const blocks: string[] = [];
  node.descendants((child) => {
    if (!child.isTextblock) {
      return true;
    }
    let text = "";
    child.forEach((inline) => {
      const kinds = inline.marks
        .map((mark) => mark.type.name)
        .filter((name) => name === "insertion" || name === "deletion")
        .map((name) => (name === "insertion" ? "+" : "-"))
        .join("");
      text += kinds ? `[${kinds}${inline.text}]` : inline.text;
    });
    blocks.push(text);
    return false;
  });
  return blocks.join("|");
}

describe("trackChanges", () => {
  it("marks typed text as an insertion by the author", () => {
    let state = cursor(suggestingState(doc(paragraph("hello"))), 6);
    state = apply(state, state.tr.insertText(" world"));

    expect(describeDoc(state.doc)).toEqual("hello[+ world]");
    const [suggestion] = findSuggestions(state.doc);
    expect(suggestion.userId).toEqual(ada);
    expect(suggestion.createdAt).toEqual(start.toISOString());
    expect(suggestion.ranges).toEqual([
      { from: 6, to: 12, kind: SuggestionKind.Insertion },
    ]);
    expect(state.selection.head).toEqual(12);
  });

  it("does not keep a typed shortcut that a command replaces", () => {
    // What a menu trigger or a Markdown shortcut does: the typed characters
    // are removed again and something else takes their place.
    let state = cursor(suggestingState(doc(paragraph("hello"))), 6);
    for (const character of "/tab") {
      state = apply(state, state.tr.insertText(character));
    }
    expect(describeDoc(state.doc)).toEqual("hello[+/tab]");

    state = apply(state, state.tr.delete(6, 10));
    expect(describeDoc(state.doc)).toEqual("hello");
    expect(hasSuggestions(state.doc)).toBe(false);
  });

  it("records the text of a heading shortcut only once", () => {
    let state = cursor(suggestingState(doc(paragraph("title"))), 1);
    state = apply(state, state.tr.insertText("#"));
    state = apply(state, state.tr.insertText(" "));
    state = apply(
      state,
      state.tr.delete(1, 3).setBlockType(1, 1, nodes.heading, { level: 1 })
    );

    expect(state.doc.firstChild?.type.name).toEqual("heading");
    expect(describeDoc(state.doc)).toEqual("title");
  });

  it("extends the suggestion as the author keeps typing", () => {
    let state = cursor(suggestingState(doc(paragraph("ab"))), 3);
    state = apply(state, state.tr.insertText("c"));
    state = apply(state, state.tr.insertText("d"));

    expect(describeDoc(state.doc)).toEqual("ab[+cd]");
    expect(findSuggestions(state.doc)).toHaveLength(1);
  });

  it("starts a new suggestion after the merge window", () => {
    let now = start;
    let state = cursor(
      suggestingState(doc(paragraph("ab")), ada, () => now),
      3
    );
    state = apply(state, state.tr.insertText("c"));
    now = new Date(start.getTime() + 6 * 60 * 1000);
    state = apply(state, state.tr.insertText("d"));

    expect(findSuggestions(state.doc)).toHaveLength(2);
  });

  it("keeps text deleted with backspace and puts the cursor before it", () => {
    let state = cursor(suggestingState(doc(paragraph("abc"))), 4);
    state = apply(state, state.tr.delete(3, 4));
    expect(describeDoc(state.doc)).toEqual("ab[-c]");
    expect(state.selection.head).toEqual(3);

    state = apply(state, state.tr.delete(2, 3));
    expect(describeDoc(state.doc)).toEqual("a[-bc]");
    expect(state.selection.head).toEqual(2);
    expect(findSuggestions(state.doc)).toHaveLength(1);
  });

  it("puts the cursor after text deleted with forward delete", () => {
    let state = cursor(suggestingState(doc(paragraph("abc"))), 1);
    state = apply(state, state.tr.delete(1, 2));

    expect(describeDoc(state.doc)).toEqual("[-a]bc");
    expect(state.selection.head).toEqual(2);
  });

  it("skips over text that is already deleted", () => {
    let state = cursor(suggestingState(doc(paragraph("abc"))), 4);
    state = apply(state, state.tr.delete(3, 4));
    state = cursor(state, 4);
    state = apply(state, state.tr.delete(3, 4));

    expect(describeDoc(state.doc)).toEqual("ab[-c]");
    expect(state.selection.head).toEqual(3);
  });

  it("records a replacement as one suggestion", () => {
    let state = select(suggestingState(doc(paragraph("one two"))), 5, 8);
    state = apply(state, state.tr.insertText("2"));

    expect(describeDoc(state.doc)).toEqual("one [-two][+2]");
    expect(findSuggestions(state.doc)).toHaveLength(1);
    expect(state.selection.head).toEqual(9);
  });

  it("really deletes text that the author suggested", () => {
    let state = cursor(suggestingState(doc(paragraph("ab"))), 3);
    state = apply(state, state.tr.insertText("cd"));
    state = apply(state, state.tr.delete(4, 5));

    expect(describeDoc(state.doc)).toEqual("ab[+c]");

    state = select(state, 2, 4);
    state = apply(state, state.tr.deleteSelection());
    expect(describeDoc(state.doc)).toEqual("a[-b]");
  });

  it("marks the insertion of another author as deleted", () => {
    let state = cursor(suggestingState(doc(paragraph("ab")), bob), 3);
    state = apply(state, state.tr.insertText("c"));

    state = suggestingState(state.doc, ada);
    state = cursor(state, 4);
    state = apply(state, state.tr.delete(3, 4));

    expect(describeDoc(state.doc)).toEqual("ab[+-c]");
    expect(findSuggestions(state.doc)).toHaveLength(2);
  });

  it("does not give text typed inside a deletion the deletion mark", () => {
    let state = select(suggestingState(doc(paragraph("abcd"))), 2, 4);
    state = apply(state, state.tr.deleteSelection());
    expect(describeDoc(state.doc)).toEqual("a[-bc]d");

    state = cursor(state, 3);
    state = apply(state, state.tr.insertText("X"));
    expect(describeDoc(state.doc)).toEqual("a[-b][+X][-c]d");
  });

  it("keeps the blocks of a deletion across blocks", () => {
    let state = select(
      suggestingState(doc(paragraph("foobar"), paragraph("bazqux"))),
      4,
      12
    );
    state = apply(state, state.tr.deleteSelection());

    expect(describeDoc(state.doc)).toEqual("foo[-bar]|[-baz]qux");
    expect(findSuggestions(state.doc)).toHaveLength(1);
  });

  it("applies the joining of two blocks directly", () => {
    let state = cursor(
      suggestingState(doc(paragraph("foo"), paragraph("bar"))),
      6
    );
    state = apply(state, state.tr.join(5));

    expect(describeDoc(state.doc)).toEqual("foobar");
  });

  it("applies deletions in a code block directly", () => {
    let state = cursor(
      suggestingState(
        doc(nodes.code_block.create(null, schema.text("let a = 1;")))
      ),
      4
    );
    state = apply(state, state.tr.delete(1, 4));

    expect(state.doc.textContent).toEqual(" a = 1;");
    expect(findSuggestions(state.doc)).toHaveLength(0);
  });

  it("applies the replacement of a whole block directly", () => {
    let state = cursor(
      suggestingState(doc(paragraph("first"), paragraph("second"))),
      2
    );
    state = apply(state, state.tr.replaceWith(7, 15, paragraph("changed")));

    expect(describeDoc(state.doc)).toEqual("first|changed");
  });

  it("does not record transactions that are marked to be skipped", () => {
    let state = cursor(suggestingState(doc(paragraph("abc"))), 4);
    state = apply(state, skipSuggestions(state.tr.insertText("d")));
    state = apply(state, state.tr.insertText("e").setMeta("history$", {}));
    state = apply(state, state.tr.delete(1, 2).setMeta("addToHistory", false));

    expect(describeDoc(state.doc)).toEqual("bcde");
  });

  it("removes suggestion marks from pasted content", () => {
    const pasted = schema.text("old", [
      marks.deletion.create({ id: "other", userId: bob, createdAt: null }),
    ]);
    let state = cursor(suggestingState(doc(paragraph("ab"))), 3);
    state = apply(state, state.tr.insert(3, pasted));

    expect(describeDoc(state.doc)).toEqual("ab[+old]");
    expect(findSuggestions(state.doc)[0].userId).toEqual(ada);
  });
});

describe("resolveSuggestions", () => {
  /** Replaces "two" by "2" and deletes across the two paragraphs. */
  function suggested() {
    let state = select(
      suggestingState(doc(paragraph("one two"), paragraph("three four"))),
      5,
      8
    );
    state = apply(state, state.tr.insertText("2"));
    return state;
  }

  const resolved = (
    state: EditorState,
    resolution: "accept" | "reject",
    id?: string
  ) => {
    const tr = resolveSuggestions(state, resolution, id);
    return tr ? apply(state, tr) : state;
  };

  it("accepts a suggestion by id", () => {
    const state = suggested();
    const id = suggestionIdAt(state.doc, 6);
    expect(id).toBeDefined();

    const after = resolved(state, "accept", id);
    expect(describeDoc(after.doc)).toEqual("one 2|three four");
    expect(findSuggestions(after.doc)).toHaveLength(0);
  });

  it("rejects a suggestion by id", () => {
    const state = suggested();
    const after = resolved(state, "reject", suggestionIdAt(state.doc, 6));

    expect(describeDoc(after.doc)).toEqual("one two|three four");
    expect(findSuggestions(after.doc)).toHaveLength(0);
  });

  it("does not record the resolution as a suggestion", () => {
    const state = suggested();
    const after = resolved(state, "reject");

    expect(after.doc.toJSON()).toEqual(
      doc(paragraph("one two"), paragraph("three four")).toJSON()
    );
  });

  it("only resolves the given suggestion", () => {
    let state = suggested();
    state = cursor(suggestingState(state.doc, bob), 15);
    state = apply(state, state.tr.insertText("!"));
    expect(findSuggestions(state.doc)).toHaveLength(2);

    const after = resolved(state, "accept", suggestionIdAt(state.doc, 15));
    expect(describeDoc(after.doc)).toEqual("one [-two][+2]|thre!e four");
  });

  it("joins the blocks when a deletion across blocks is accepted", () => {
    let state = select(
      suggestingState(doc(paragraph("foobar"), paragraph("bazqux"))),
      4,
      12
    );
    state = apply(state, state.tr.deleteSelection());

    expect(describeDoc(resolved(state, "accept").doc)).toEqual("fooqux");
    expect(describeDoc(resolved(state, "reject").doc)).toEqual("foobar|bazqux");
  });

  it("accepts and rejects all suggestions", () => {
    let state = suggested();
    state = cursor(state, 14);
    state = apply(state, state.tr.insertText("!"));

    expect(describeDoc(resolved(state, "accept").doc)).toEqual(
      "one 2|thr!ee four"
    );
    expect(describeDoc(resolved(state, "reject").doc)).toEqual(
      "one two|three four"
    );
  });

  it("returns nothing when there are no suggestions", () => {
    const state = suggestingState(doc(paragraph("plain")));
    expect(resolveSuggestions(state, "accept")).toBeUndefined();
    expect(resolveSuggestions(state, "accept", "missing")).toBeUndefined();
  });
});

describe("removeSuggestions", () => {
  it("returns the document as if all suggestions were rejected", () => {
    let state = select(suggestingState(doc(paragraph("one two"))), 5, 8);
    state = apply(state, state.tr.insertText("2"));
    expect(hasSuggestions(state.doc)).toBe(true);

    const before = state.doc.toJSON();
    const cleaned = nodes.doc.schema.nodeFromJSON(removeSuggestions(before));

    expect(cleaned.toJSON()).toEqual(doc(paragraph("one two")).toJSON());
    expect(hasSuggestions(cleaned)).toBe(false);
    expect(state.doc.toJSON()).toEqual(before);
  });
});

describe("suggestions in Markdown", () => {
  const attrs = { id: "s1", userId: ada, createdAt: start.toISOString() };
  const input = doc(
    paragraph(
      "keep ",
      schema.text("old", [marks.deletion.create(attrs)]),
      schema.text("new", [marks.insertion.create(attrs)]),
      " end"
    )
  );

  it("writes suggestions as CriticMarkup", () => {
    expect(serializer.serialize(input).trim()).toEqual(
      "keep {--old--}{++new++} end"
    );
  });

  it("reads CriticMarkup as suggestions", () => {
    const parsed = parser.parse(serializer.serialize(input));

    expect(describeDoc(parsed)).toEqual("keep [-old][+new] end");
    const suggestions = findSuggestions(parsed);
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0].userId).toBeNull();
  });

  it("keeps formatting inside a suggestion", () => {
    const parsed = parser.parse("a {++**bold** text++} b");
    const inserted = parsed.firstChild?.child(1);

    expect(describeDoc(parsed)).toEqual("a [+bold][+ text] b");
    expect(inserted?.marks.map((mark) => mark.type.name)).toContain("strong");
  });

  it("reads CriticMarkup inside the text of a link", () => {
    const parsed = parser.parse("[see {++this++} page](https://example.com)");
    const texts: string[] = [];
    parsed.descendants((node) => {
      if (node.isText) {
        texts.push(
          `${node.text}:${node.marks
            .map((mark) => mark.type.name)
            .sort()
            .join(",")}`
        );
      }
    });
    expect(texts).toEqual(["see :link", "this:insertion,link", " page:link"]);
  });

  it("leaves unfinished markup as text", () => {
    expect(parser.parse("a {++b and {-- c").textContent).toEqual(
      "a {++b and {-- c"
    );
  });
});
