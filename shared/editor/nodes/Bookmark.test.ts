import type { Node as ProsemirrorNode } from "prosemirror-model";
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { parser, schema, serializer } from "../../test/editor";
import { copyForDuplicate, duplicateBlock } from "../commands/duplicateBlock";
import { blockBackgroundPreset } from "../marks/BlockBackground";
import { sanitizeBookmarkAttrs } from "../../utils/bookmark";

const { nodes, marks } = schema;

const paragraph = (...content: ProsemirrorNode[]) =>
  nodes.paragraph.create(null, content);

const doc = (...content: ProsemirrorNode[]) => nodes.doc.create(null, content);

const roundTrip = (node: ProsemirrorNode) =>
  parser.parse(serializer.serialize(node));

/** Run a command with the cursor at a position, and return the new document. */
const run = (
  input: ProsemirrorNode,
  pos: number,
  command: ReturnType<typeof duplicateBlock>,
  to = pos
) => {
  let state = EditorState.create({
    doc: input,
    selection: TextSelection.create(input, pos, to),
  });
  const applied = command(state, (tr) => {
    state = state.apply(tr);
  });
  return { applied, state };
};

describe("bookmark", () => {
  const attrs = {
    href: "https://example.com/page?a=1",
    title: "A [title] with ]] brackets",
    description: "Line one\nline two",
    image: "https://example.com/image.png",
    favicon: "https://example.com/favicon.ico",
  };

  it("keeps all attributes in a markdown round-trip", () => {
    const input = doc(
      nodes.bookmark.create(sanitizeBookmarkAttrs(attrs)),
      paragraph(schema.text("after"))
    );
    expect(serializer.serialize(input)).toContain("[[bookmark {");
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps a bookmark that only has an address", () => {
    const input = doc(
      nodes.bookmark.create(sanitizeBookmarkAttrs({ href: attrs.href }))
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("drops picture addresses that are not http or https", () => {
    const parsed = parser.parse(
      '[[bookmark {"href":"https://example.com/","image":"data:text/html,x","favicon":"file:///etc/passwd","title":"x"}]]'
    );
    expect(parsed.firstChild?.attrs).toMatchObject({
      href: "https://example.com/",
      image: null,
      favicon: null,
      title: "x",
    });
  });

  it("does not create a block from markdown without a valid address", () => {
    const parsed = parser.parse(
      'before\n\n[[bookmark {"href":"javascript:alert(1)","title":"x"}]]\n\nafter'
    );
    const types: string[] = [];
    parsed.forEach((node) => types.push(node.type.name));
    expect(types).toEqual(["paragraph", "paragraph"]);
  });

  it("renders a card that opens in a new tab", () => {
    const node = nodes.bookmark.create(sanitizeBookmarkAttrs(attrs));
    const spec = JSON.stringify(nodes.bookmark.spec.toDOM?.(node));
    expect(spec).toContain(`"href":"${attrs.href}"`);
    expect(spec).toContain('"target":"_blank"');
    expect(spec).toContain("noopener");
    expect(spec).toContain(`"src":"${attrs.image}"`);
    expect(spec).toContain(`"src":"${attrs.favicon}"`);
    expect(spec).toContain('["span","example.com"]');
  });

  it("does not render an address that was stored without validation", () => {
    const node = nodes.bookmark.create({
      href: "javascript:alert(1)",
      image: "javascript:alert(2)",
    });
    const spec = JSON.stringify(nodes.bookmark.spec.toDOM?.(node));
    expect(spec).not.toContain("javascript");
    expect(spec).not.toContain('"img"');
  });
});

describe("block background", () => {
  const background = (color: string) =>
    marks.block_background.create({ color });

  it("keeps the color in a markdown round-trip", () => {
    const input = doc(
      paragraph(
        schema.text("plain ", [background("blue")]),
        schema.text("bold", [marks.strong.create(), background("blue")]),
        schema.text(" end", [background("blue")])
      ),
      nodes.heading.create({ level: 2 }, [
        schema.text("Title", [background("red")]),
      ]),
      paragraph(schema.text("no color"))
    );
    const markdown = serializer.serialize(input);
    expect(markdown.match(/\{bg:blue\}/g)).toHaveLength(1);
    expect(markdown).toContain("{bg:red}");
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("leaves text with an unknown color alone", () => {
    const parsed = parser.parse("see {bg:unknown} here");
    expect(parsed.textContent).toEqual("see {bg:unknown} here");
    expect(blockBackgroundPreset("unknown")).toBeUndefined();
  });

  it("does not render an unknown color", () => {
    const spec = JSON.stringify(
      marks.block_background.spec.toDOM?.(background("url(evil)"), true)
    );
    expect(spec).toEqual('["span",0]');
  });
});

describe("duplicateBlock", () => {
  it("copies a paragraph below itself", () => {
    const input = doc(
      paragraph(schema.text("one")),
      paragraph(schema.text("two"))
    );
    const { applied, state } = run(input, 2, duplicateBlock());
    expect(applied).toBe(true);
    expect(state.doc.childCount).toEqual(3);
    expect(state.doc.child(1).textContent).toEqual("one");
    expect(state.doc.child(2).textContent).toEqual("two");

    // The cursor is in the copy.
    expect(state.selection.$from.parent).toBe(state.doc.child(1));
  });

  it("copies the whole list item with its nested content", () => {
    const item = nodes.list_item.create(null, [
      paragraph(schema.text("item")),
      nodes.bullet_list.create(null, [
        nodes.list_item.create(null, [paragraph(schema.text("nested"))]),
      ]),
    ]);
    const input = doc(nodes.bullet_list.create(null, [item]));
    const { state } = run(input, 4, duplicateBlock());
    const list = state.doc.child(0);
    expect(list.childCount).toEqual(2);
    expect(list.child(1).textContent).toEqual("itemnested");
  });

  it("copies a selected block node", () => {
    const input = doc(
      nodes.bookmark.create({ href: "https://example.com/" }),
      paragraph(schema.text("after"))
    );
    let state = EditorState.create({
      doc: input,
      selection: NodeSelection.create(input, 0),
    });
    duplicateBlock()(state, (tr) => {
      state = state.apply(tr);
    });
    expect(state.doc.child(1).type.name).toEqual("bookmark");
    expect(state.doc.childCount).toEqual(3);
  });

  it("removes anchors and comments from the copy and renews ids", () => {
    const toggle = nodes.container_toggle.create({ id: "original" }, [
      paragraph(
        schema.text("text", [
          marks.block_anchor.create({ id: "abcdef1234" }),
          marks.strong.create(),
        ])
      ),
    ]);
    const copy = copyForDuplicate(toggle);
    expect(copy.attrs.id).not.toEqual("original");
    expect(copy.textContent).toEqual("text");

    const text = copy.firstChild?.firstChild;
    expect(text?.marks.map((mark) => mark.type.name)).toEqual(["strong"]);
  });
});

describe("copyForDuplicate", () => {
  it("gives the suggestions of the copy new ids", () => {
    const attrs = {
      id: "s1",
      userId: "c79eb4fb-1696-4c1c-ab7b-4245f06c8447",
      createdAt: "2026-12-27T10:00:00.000Z",
    };
    const input = paragraph(
      schema.text("a", [marks.insertion.create(attrs)]),
      schema.text("b"),
      schema.text("c", [marks.insertion.create(attrs)]),
      schema.text("d", [marks.deletion.create({ ...attrs, id: "s2" })])
    );
    const copy = copyForDuplicate(input);
    const ids = ["a", "c", "d"].map((text, index) => {
      const child = copy.child(index === 0 ? 0 : index + 1);
      expect(child.text).toEqual(text);
      return child.marks[0].attrs.id;
    });

    expect(ids[0]).not.toEqual("s1");
    expect(ids[1]).toEqual(ids[0]);
    expect(ids[2]).not.toEqual("s2");
    expect(ids[2]).not.toEqual(ids[0]);
    expect(copy.child(0).marks[0].attrs.userId).toEqual(attrs.userId);
  });
});
