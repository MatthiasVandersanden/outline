import type { PropertyDefinition } from "../types";
import { PropertyType } from "../types";
import {
  ButtonActionType,
  ButtonParent,
  ButtonValidation,
  createButtonAction,
  isButtonActionComplete,
  isSettableProperty,
  parseButtonAttrs,
  resolveButtonValues,
  sanitizeButtonAttrs,
} from "./button";

const templateId = "1b671a64-40d5-491e-99b0-da01ff1f3341";

const status: PropertyDefinition = {
  id: "status",
  name: "Status",
  type: PropertyType.Select,
  options: [{ id: "done", name: "Done", color: "#00D084" }],
};
const score: PropertyDefinition = {
  id: "score",
  name: "Score",
  type: PropertyType.Number,
};
const rollup: PropertyDefinition = {
  id: "total",
  name: "Total",
  type: PropertyType.Rollup,
};

describe("sanitizeButtonAttrs", () => {
  it("returns the defaults for a value that is not an object", () => {
    expect(sanitizeButtonAttrs(null)).toEqual({
      label: "",
      color: null,
      actions: [],
    });
    expect(sanitizeButtonAttrs("x")).toEqual(sanitizeButtonAttrs(undefined));
  });

  it("keeps valid attributes unchanged", () => {
    const attrs = {
      label: "New meeting",
      color: "#FF5C80",
      actions: [
        { type: ButtonActionType.InsertTemplate, templateId },
        {
          type: ButtonActionType.CreateDocument,
          templateId,
          title: "Meeting",
          parent: ButtonParent.Collection,
          properties: { status: "done", score: 3, tags: ["a"], old: null },
          open: true,
        },
        { type: ButtonActionType.SetProperties, values: { done: true } },
        { type: ButtonActionType.OpenLink, href: "https://example.com/a" },
      ],
    };
    expect(sanitizeButtonAttrs(attrs)).toEqual(attrs);
  });

  it("limits the label, the color and the number of steps", () => {
    const attrs = sanitizeButtonAttrs({
      label: "x".repeat(500),
      color: "red; background: url(x)",
      actions: Array.from({ length: 50 }, () => ({
        type: ButtonActionType.OpenLink,
        href: "https://example.com",
      })),
    });
    expect(attrs.label).toHaveLength(ButtonValidation.maxLabelLength);
    expect(attrs.color).toBeNull();
    expect(attrs.actions).toHaveLength(ButtonValidation.maxActions);
  });

  it("drops steps of an unknown kind", () => {
    const attrs = sanitizeButtonAttrs({
      actions: [{ type: "runScript", code: "x" }, null, 4, []],
    });
    expect(attrs.actions).toEqual([]);
  });

  it("removes a link with a protocol that is not allowed", () => {
    const attrs = sanitizeButtonAttrs({
      actions: [
        { type: ButtonActionType.OpenLink, href: "javascript:alert(1)" },
        { type: ButtonActionType.OpenLink, href: "data:text/html,x" },
        { type: ButtonActionType.OpenLink, href: " mailto:a@example.com " },
      ],
    });
    expect(attrs.actions).toEqual([
      { type: ButtonActionType.OpenLink, href: "" },
      { type: ButtonActionType.OpenLink, href: "" },
      { type: ButtonActionType.OpenLink, href: "mailto:a@example.com" },
    ]);
  });

  it("replaces ids that are not valid and values of a wrong shape", () => {
    const attrs = sanitizeButtonAttrs({
      actions: [
        { type: ButtonActionType.InsertTemplate, templateId: "../etc" },
        {
          type: ButtonActionType.CreateDocument,
          templateId: 5,
          title: 7,
          parent: "elsewhere",
          properties: {
            "bad key!": "x",
            nested: { a: 1 },
            nan: Number.NaN,
            list: ["a", 1, "b"],
          },
          open: "yes",
        },
        { type: ButtonActionType.SetProperties, values: "all" },
      ],
    });
    expect(attrs.actions).toEqual([
      { type: ButtonActionType.InsertTemplate, templateId: null },
      {
        type: ButtonActionType.CreateDocument,
        templateId: null,
        title: "",
        parent: ButtonParent.Current,
        properties: { list: ["a", "b"] },
        open: false,
      },
      { type: ButtonActionType.SetProperties, values: {} },
    ]);
  });
});

describe("parseButtonAttrs", () => {
  it("returns the defaults for text that is not JSON", () => {
    expect(parseButtonAttrs("{")).toEqual(sanitizeButtonAttrs(undefined));
    expect(parseButtonAttrs(null)).toEqual(sanitizeButtonAttrs(undefined));
  });

  it("reads valid JSON", () => {
    expect(parseButtonAttrs('{"label":"Go"}').label).toEqual("Go");
  });
});

describe("isButtonActionComplete", () => {
  it("is false for a new step that still needs a choice", () => {
    expect(
      isButtonActionComplete(createButtonAction(ButtonActionType.OpenLink))
    ).toBe(false);
    expect(
      isButtonActionComplete(
        createButtonAction(ButtonActionType.InsertTemplate)
      )
    ).toBe(false);
    expect(
      isButtonActionComplete(createButtonAction(ButtonActionType.SetProperties))
    ).toBe(false);
  });

  it("is true for a step that creates a document", () => {
    expect(
      isButtonActionComplete(
        createButtonAction(ButtonActionType.CreateDocument)
      )
    ).toBe(true);
  });
});

describe("isSettableProperty", () => {
  it("excludes calculated properties", () => {
    expect(isSettableProperty(score)).toBe(true);
    expect(isSettableProperty(rollup)).toBe(false);
  });
});

describe("resolveButtonValues", () => {
  it("normalizes values and leaves out unknown properties", () => {
    expect(
      resolveButtonValues([status, score], {
        status: "done",
        score: 2,
        deleted: "x",
      })
    ).toEqual({ status: "done", score: 2 });
  });

  it("keeps null, which clears a property", () => {
    expect(resolveButtonValues([score], { score: null })).toEqual({
      score: null,
    });
  });

  it("throws for a value that does not fit its property", () => {
    expect(() => resolveButtonValues([status], { status: "gone" })).toThrow(
      "Status"
    );
    expect(() => resolveButtonValues([score], { score: "3" })).toThrow();
    expect(() => resolveButtonValues([rollup], { total: 1 })).toThrow();
  });
});
