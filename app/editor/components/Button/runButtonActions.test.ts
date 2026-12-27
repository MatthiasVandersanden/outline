import type { PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import type { ButtonAction } from "@shared/utils/button";
import { ButtonActionType, ButtonParent } from "@shared/utils/button";
import type { ButtonAbilities, ButtonRunContext } from "./runButtonActions";
import {
  blockedAction,
  runButtonActions,
  runnableActions,
} from "./runButtonActions";

const templateId = "1b671a64-40d5-491e-99b0-da01ff1f3341";

const score: PropertyDefinition = {
  id: "score",
  name: "Score",
  type: PropertyType.Number,
};

const insertTemplate: ButtonAction = {
  type: ButtonActionType.InsertTemplate,
  templateId,
};
const openLink: ButtonAction = {
  type: ButtonActionType.OpenLink,
  href: "https://example.com",
};
const setProperties: ButtonAction = {
  type: ButtonActionType.SetProperties,
  values: { score: 5 },
};
const createChild: ButtonAction = {
  type: ButtonActionType.CreateDocument,
  templateId: null,
  title: " Row ",
  parent: ButtonParent.Current,
  properties: { score: 1, deleted: "x" },
  open: true,
};

const none: ButtonAbilities = {
  canEdit: false,
  canSetProperties: false,
  canCreateChild: false,
  canCreateInCollection: false,
};

function setup(definitions: PropertyDefinition[] = [score]) {
  const calls: string[] = [];
  const context: ButtonRunContext = {
    definitions,
    insertTemplate: vi.fn(async (id: string) => {
      calls.push(`insert:${id}`);
    }),
    createDocument: vi.fn(async () => {
      calls.push("create");
      return "/doc/row";
    }),
    setProperties: vi.fn(async () => {
      calls.push("set");
    }),
    openLink: vi.fn((href: string) => {
      calls.push(`link:${href}`);
    }),
    openDocument: vi.fn((path: string) => {
      calls.push(`open:${path}`);
    }),
  };
  return { calls, context };
}

describe("runnableActions", () => {
  it("leaves out steps that are not configured", () => {
    expect(
      runnableActions([
        { type: ButtonActionType.OpenLink, href: "" },
        { type: ButtonActionType.InsertTemplate, templateId: null },
        openLink,
      ])
    ).toEqual([openLink]);
  });
});

describe("blockedAction", () => {
  it("allows a link for a user without any rights", () => {
    expect(blockedAction([openLink], none)).toBeUndefined();
  });

  it("blocks each other step without the matching right", () => {
    expect(blockedAction([openLink, insertTemplate], none)).toEqual(
      insertTemplate
    );
    expect(blockedAction([setProperties], none)).toEqual(setProperties);
    expect(blockedAction([createChild], none)).toEqual(createChild);
  });

  it("checks the right that fits where the document is created", () => {
    const atRoot: ButtonAction = {
      ...createChild,
      parent: ButtonParent.Collection,
    };
    const abilities = { ...none, canCreateInCollection: true };
    expect(blockedAction([atRoot], abilities)).toBeUndefined();
    expect(blockedAction([createChild], abilities)).toEqual(createChild);
  });

  it("ignores steps that will not run", () => {
    expect(
      blockedAction(
        [{ type: ButtonActionType.InsertTemplate, templateId: null }],
        none
      )
    ).toBeUndefined();
  });

  it("allows everything with all rights", () => {
    expect(
      blockedAction([insertTemplate, createChild, setProperties, openLink], {
        canEdit: true,
        canSetProperties: true,
        canCreateChild: true,
        canCreateInCollection: true,
      })
    ).toBeUndefined();
  });
});

describe("runButtonActions", () => {
  it("opens links first and runs the other steps in order", async () => {
    const { calls, context } = setup();
    await runButtonActions(
      [insertTemplate, createChild, setProperties, openLink],
      context
    );
    expect(calls).toEqual([
      "link:https://example.com",
      `insert:${templateId}`,
      "create",
      "open:/doc/row",
      "set",
    ]);
  });

  it("creates the document with a trimmed title and current properties", async () => {
    const { context } = setup();
    await runButtonActions([createChild], context);
    expect(context.createDocument).toHaveBeenCalledWith({
      templateId: undefined,
      title: "Row",
      parent: ButtonParent.Current,
      properties: { score: 1 },
    });
  });

  it("leaves the title to the template when none is given", async () => {
    const { context } = setup();
    await runButtonActions(
      [{ ...createChild, templateId, title: "", open: false }],
      context
    );
    expect(context.createDocument).toHaveBeenCalledWith(
      expect.objectContaining({ templateId, title: undefined })
    );
    expect(context.openDocument).not.toHaveBeenCalled();
  });

  it("does not save when all properties of the step were deleted", async () => {
    const { context } = setup([]);
    await runButtonActions([setProperties], context);
    expect(context.setProperties).not.toHaveBeenCalled();
  });

  it("runs nothing when a value does not fit its property", async () => {
    const { calls, context } = setup();
    await expect(
      runButtonActions(
        [
          openLink,
          { type: ButtonActionType.SetProperties, values: { score: "5" } },
        ],
        context
      )
    ).rejects.toThrow("Score");
    expect(calls).toEqual([]);
  });

  it("stops at a step that fails", async () => {
    const { calls, context } = setup();
    context.setProperties = vi.fn(async () => {
      throw new Error("Unauthorized");
    });
    await expect(
      runButtonActions([setProperties, createChild], context)
    ).rejects.toThrow("Unauthorized");
    expect(calls).toEqual([]);
  });
});
