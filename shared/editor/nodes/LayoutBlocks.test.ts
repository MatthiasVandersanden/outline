import type { Node as ProsemirrorNode } from "prosemirror-model";
import { parser, schema, serializer } from "../../test/editor";

const { nodes } = schema;

const paragraph = (text?: string) =>
  nodes.paragraph.create(null, text ? schema.text(text) : undefined);

const doc = (...content: ProsemirrorNode[]) => nodes.doc.create(null, content);

const roundTrip = (node: ProsemirrorNode) =>
  parser.parse(serializer.serialize(node));

describe("layout blocks markdown round-trip", () => {
  it("keeps a table of contents and breadcrumbs", () => {
    const input = doc(
      nodes.breadcrumbs.create(),
      nodes.table_of_contents.create(),
      nodes.heading.create({ level: 2 }, schema.text("Title")),
      paragraph("text")
    );
    expect(serializer.serialize(input)).toContain("[[toc]]");
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("does not treat a marker inside a sentence as a block", () => {
    const parsed = parser.parse("see [[toc]] here");
    expect(parsed.firstChild?.type.name).toEqual("paragraph");
    expect(parsed.textContent).toEqual("see [[toc]] here");
  });

  it("keeps an audio block", () => {
    const input = doc(
      nodes.audio.create({
        src: "/api/attachments.redirect?id=x",
        title: "My recording.mp3",
      }),
      paragraph("after")
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps a footnote with brackets in its text", () => {
    const input = doc(
      nodes.paragraph.create(null, [
        schema.text("Claim"),
        nodes.footnote.create({ text: "Source [1] with \\ slash" }),
        schema.text(" continues"),
      ])
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps columns with mixed content", () => {
    const input = doc(
      nodes.columns.create(null, [
        nodes.column.create(null, [
          nodes.heading.create({ level: 3 }, schema.text("Left")),
          paragraph("one"),
        ]),
        nodes.column.create(null, [
          nodes.bullet_list.create(null, [
            nodes.list_item.create(null, [paragraph("item")]),
          ]),
        ]),
        nodes.column.create(null, [paragraph("three")]),
      ]),
      paragraph("after")
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps tabs with titles", () => {
    const input = doc(
      nodes.tabs.create(null, [
        nodes.tab.create({ title: "macOS" }, [paragraph("brew install")]),
        nodes.tab.create({ title: "Windows 11" }, [
          paragraph("winget install"),
        ]),
      ])
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps layout blocks that are nested in each other", () => {
    const inner = nodes.columns.create(null, [
      nodes.column.create(null, [paragraph("a")]),
      nodes.column.create(null, [paragraph("b")]),
    ]);
    const input = doc(
      nodes.columns.create(null, [
        nodes.column.create(null, [
          nodes.tabs.create(null, [
            nodes.tab.create({ title: "One" }, [inner, paragraph("below")]),
            nodes.tab.create({ title: "Two" }, [paragraph("c")]),
          ]),
        ]),
        nodes.column.create(null, [
          nodes.container_notice.create({ style: "info" }, [paragraph("n")]),
        ]),
      ])
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("keeps the custom icon and color of a notice", () => {
    const input = doc(
      nodes.container_notice.create(
        { style: "tip", icon: "💡", color: "#FF5C80" },
        [paragraph("Remember this")]
      )
    );
    expect(serializer.serialize(input)).toContain(
      ":::tip icon=💡 color=#FF5C80"
    );
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("parses a notice without options as before", () => {
    const parsed = parser.parse(":::warning\nCareful\n:::");
    expect(parsed.firstChild?.attrs).toMatchObject({
      style: "warning",
      icon: null,
      color: null,
    });
  });
});

describe("database and synced blocks", () => {
  const view = {
    id: "v1",
    name: "Open items",
    type: "gallery",
    filters: [{ propertyId: "status", operator: "is", value: "open" }],
    sorts: [{ propertyId: "__title", direction: "desc" }],
    hidden: ["score"],
  };

  it("keeps a database block with its views", () => {
    const input = doc(
      nodes.database.create({ scope: "collection", views: [view] }),
      paragraph("after")
    );
    expect(serializer.serialize(input)).toContain("[[database {");
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());
  });

  it("drops invalid parts of stored views", () => {
    const parsed = parser.parse(
      `[[database ${JSON.stringify({
        scope: "everything",
        views: [
          {
            ...view,
            type: "kanban",
            filters: [{ propertyId: "a b", operator: "is" }, { operator: 1 }],
            sorts: [{ propertyId: "status", direction: "sideways" }],
            hidden: ["ok", 5, "<script>"],
          },
          "nope",
        ],
      })}]]`
    );
    expect(parsed.firstChild?.type.name).toEqual("database");
    expect(parsed.firstChild?.attrs).toEqual({
      scope: "children",
      views: [
        {
          id: "v1",
          name: "Open items",
          type: "table",
          filters: [],
          sorts: [{ propertyId: "status", direction: "asc" }],
          hidden: ["ok"],
        },
      ],
    });
  });

  it("gives a database with broken JSON a default view", () => {
    const parsed = parser.parse("[[database {not json]]");
    expect(parsed.firstChild?.type.name).toEqual("database");
    expect(parsed.firstChild?.attrs.views).toHaveLength(1);
  });

  it("keeps a synced block and rejects a source that is not an id", () => {
    const documentId = "6d1b5a3e-8f0c-4c57-9b7e-2a4f5d6c7e8f";
    const input = doc(nodes.synced_block.create({ documentId }), paragraph());
    expect(serializer.serialize(input)).toContain(`[[synced ${documentId}]]`);
    expect(roundTrip(input).toJSON()).toEqual(input.toJSON());

    const parsed = parser.parse("[[synced javascript:alert(1)]]");
    expect(parsed.firstChild?.type.name).toEqual("synced_block");
    expect(parsed.firstChild?.attrs.documentId).toBeNull();
  });
});

describe("typed table columns", () => {
  it("keeps the type of a column in the document", () => {
    const cell = nodes.th.create({ format: "number" }, paragraph("Price"));
    expect(cell.toJSON().attrs.format).toEqual("number");
    expect(schema.nodeFromJSON(cell.toJSON()).attrs.format).toEqual("number");
  });
});
