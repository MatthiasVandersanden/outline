import { JSDOM } from "jsdom";
import type { Node as ProsemirrorNode } from "prosemirror-model";
import { parser, schema, serializer } from "../../test/editor";
import { ButtonActionType, ButtonParent } from "../../utils/button";

const { nodes } = schema;

const paragraph = (text: string) =>
  nodes.paragraph.create(null, schema.text(text));

const doc = (...content: ProsemirrorNode[]) => nodes.doc.create(null, content);

const attrs = {
  label: "New [[meeting]]",
  color: "#FF5C80",
  actions: [
    {
      type: ButtonActionType.CreateDocument,
      templateId: null,
      title: "Meeting",
      parent: ButtonParent.Current,
      properties: { status: "open" },
      open: true,
    },
    { type: ButtonActionType.OpenLink, href: "https://example.com" },
  ],
};

describe("button block", () => {
  it("keeps its attributes through markdown", () => {
    const input = doc(
      paragraph("before"),
      nodes.button.create(attrs),
      paragraph("after")
    );
    expect(serializer.serialize(input)).toContain("[[button {");
    expect(parser.parse(serializer.serialize(input)).toJSON()).toEqual(
      input.toJSON()
    );
  });

  it("sanitizes attributes read from markdown", () => {
    const parsed = parser.parse(
      '[[button {"label":"Go","color":"red","actions":[{"type":"openLink","href":"javascript:alert(1)"},{"type":"other"}]}]]'
    );
    expect(parsed.firstChild?.type.name).toEqual("button");
    expect(parsed.firstChild?.attrs).toEqual({
      label: "Go",
      color: null,
      actions: [{ type: ButtonActionType.OpenLink, href: "" }],
    });
  });

  it("falls back to the defaults for a payload that is not JSON", () => {
    const parsed = parser.parse("[[button nope]]");
    expect(parsed.firstChild?.attrs).toEqual({
      label: "",
      color: null,
      actions: [],
    });
  });

  it("keeps the steps of a button pasted from this page only", () => {
    const rendered = nodes.button.spec.toDOM?.(nodes.button.create(attrs));
    const rule = nodes.button.spec.parseDOM?.[0];
    if (!Array.isArray(rendered) || !rule?.getAttrs) {
      throw new Error("The button has no DOM form");
    }

    const element = (origin: string) => {
      const dom = new JSDOM("<div></div>").window.document.createElement("div");
      dom.setAttribute("data-button", JSON.stringify(attrs));
      dom.setAttribute("data-button-origin", origin);
      return dom;
    };

    expect(
      rule.getAttrs(element(String(rendered[1]["data-button-origin"])))
    ).toEqual(attrs);
    expect(rule.getAttrs(element("guess"))).toEqual({ ...attrs, actions: [] });
  });

  it("writes sanitized attributes and the label to the DOM", () => {
    const node = nodes.button.create({
      label: "Go",
      color: "red",
      actions: [{ type: "other" }],
    });
    expect(nodes.button.spec.toDOM?.(node)).toEqual([
      "div",
      {
        class: "button-block",
        "data-button": '{"label":"Go","color":null,"actions":[]}',
        "data-button-origin": expect.any(String),
      },
      ["span", {}, "Go"],
    ]);
  });
});
