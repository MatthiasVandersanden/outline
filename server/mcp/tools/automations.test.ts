import type {
  AutomationAction,
  AutomationTrigger,
  PropertyDefinition,
} from "@shared/types";
import {
  AutomationActionType,
  AutomationTriggerType,
  CollectionPermission,
  PropertyType,
} from "@shared/types";
import { Automation } from "@server/models";
import { buildCollection } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import { buildOAuthUser, callMcpTool } from "@server/test/McpHelper";

const server = getTestServer();

const definitions: PropertyDefinition[] = [
  {
    id: "status",
    name: "Status",
    type: PropertyType.Select,
    options: [{ id: "done", name: "Done", color: "#00D084" }],
  },
  { id: "score", name: "Score", type: PropertyType.Number },
];

const trigger: AutomationTrigger = {
  type: AutomationTriggerType.PropertyChanged,
  propertyId: "status",
  to: "done",
};
const actions: AutomationAction[] = [
  { type: AutomationActionType.SetProperty, propertyId: "score", value: 5 },
];

function first(res: Awaited<ReturnType<typeof callMcpTool>>) {
  return JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
}

describe("automation tools", () => {
  it("creates, lists, updates and deletes an automation", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: definitions,
    });

    const created = await callMcpTool(
      server,
      accessToken,
      "create_automation",
      { collectionId: collection.id, name: "Score done", trigger, actions }
    );
    expect(created?.result?.isError).toBeFalsy();
    const automation = first(created);
    expect(automation.name).toEqual("Score done");
    expect(automation.enabled).toBe(true);
    expect(automation.actorId).toEqual(user.id);
    expect(automation.trigger).toEqual(trigger);

    const listed = await callMcpTool(server, accessToken, "list_automations", {
      collectionId: collection.id,
    });
    expect(first(listed).id).toEqual(automation.id);

    const updated = await callMcpTool(
      server,
      accessToken,
      "update_automation",
      { id: automation.id, name: "Renamed", enabled: false }
    );
    expect(updated?.result?.isError).toBeFalsy();
    expect(first(updated).name).toEqual("Renamed");
    expect(first(updated).enabled).toBe(false);

    const deleted = await callMcpTool(
      server,
      accessToken,
      "delete_automation",
      { id: automation.id }
    );
    expect(deleted?.result?.isError).toBeFalsy();
    expect(await Automation.findByPk(automation.id)).toBeNull();
  });

  it("rejects a trigger or an action that is not valid", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: definitions,
    });

    const unknownProperty = await callMcpTool(
      server,
      accessToken,
      "create_automation",
      {
        collectionId: collection.id,
        name: "Broken",
        trigger,
        actions: [{ type: "setProperty", propertyId: "missing", value: 1 }],
      }
    );
    expect(unknownProperty?.result?.isError).toBe(true);

    const unknownTrigger = await callMcpTool(
      server,
      accessToken,
      "create_automation",
      {
        collectionId: collection.id,
        name: "Broken",
        trigger: { type: "nonsense" },
        actions,
      }
    );
    expect(unknownTrigger?.result?.isError ?? !!unknownTrigger?.error).toBe(
      true
    );
    expect(
      await Automation.count({ where: { collectionId: collection.id } })
    ).toEqual(0);
  });

  it("is only for users that can manage the collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.Read,
      propertyDefinitions: definitions,
    });
    const automation = await Automation.create({
      teamId: user.teamId,
      collectionId: collection.id,
      createdById: collection.createdById,
      actorId: collection.createdById,
      name: "Theirs",
      enabled: true,
      trigger,
      actions,
    });

    const calls: [string, Record<string, unknown>][] = [
      ["list_automations", { collectionId: collection.id }],
      [
        "create_automation",
        { collectionId: collection.id, name: "Mine", trigger, actions },
      ],
      ["update_automation", { id: automation.id, enabled: false }],
      ["delete_automation", { id: automation.id }],
    ];
    for (const [tool, args] of calls) {
      const res = await callMcpTool(server, accessToken, tool, args);
      expect(res?.result?.isError).toBe(true);
      expect(JSON.stringify(res?.result?.content)).not.toContain("Theirs");
    }

    await automation.reload();
    expect(automation.enabled).toBe(true);
    expect(
      await Automation.count({ where: { collectionId: collection.id } })
    ).toEqual(1);
  });
});
