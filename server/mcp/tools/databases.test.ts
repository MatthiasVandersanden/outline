import type { PropertyDefinition } from "@shared/types";
import { CollectionPermission, PropertyType } from "@shared/types";
import { buildCollection, buildDocument } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import { buildOAuthUser, callMcpTool } from "@server/test/McpHelper";

const server = getTestServer();

const definitions: PropertyDefinition[] = [
  {
    id: "status",
    name: "Status",
    type: PropertyType.Select,
    options: [
      { id: "draft", name: "Draft", color: "#FF825C" },
      { id: "done", name: "Done", color: "#00D084" },
    ],
  },
  { id: "words", name: "Words", type: PropertyType.Number },
];

interface Result {
  collectionId: string;
  propertyDefinitions: PropertyDefinition[];
  total: number;
  truncated: boolean;
  rows: {
    id: string;
    title: string;
    url: string;
    properties: Record<string, unknown>;
  }[];
}

function parse(res: Awaited<ReturnType<typeof callMcpTool>>): Result {
  return JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
}

describe("list_database_rows", () => {
  it("returns the rows of a collection with definitions, filtered and sorted", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: definitions,
    });
    const values = [
      { title: "A", properties: { status: "done", words: 300 } },
      { title: "B", properties: { status: "draft", words: 100 } },
      { title: "C", properties: { status: "done", words: 900 } },
    ];
    for (const value of values) {
      await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
        ...value,
      });
    }

    const res = await callMcpTool(server, accessToken, "list_database_rows", {
      collectionId: collection.id,
      filters: [{ propertyId: "status", operator: "is", value: "done" }],
      sorts: [{ propertyId: "words", direction: "desc" }],
    });

    expect(res?.result?.isError).toBeFalsy();
    const data = parse(res);
    expect(data.collectionId).toEqual(collection.id);
    expect(data.propertyDefinitions.map((d) => d.id)).toEqual([
      "status",
      "words",
    ]);
    expect(data.total).toEqual(2);
    expect(data.truncated).toEqual(false);
    expect(data.rows.map((row) => row.title)).toEqual(["C", "A"]);
    expect(data.rows[0].properties).toEqual({ status: "done", words: 900 });
    expect(data.rows[0].url).toMatch(/^https?:\/\//);
  });

  it("returns only the documents nested under a parent, with pagination", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: definitions,
    });
    const parent = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    for (const title of ["A", "B"]) {
      await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
        parentDocumentId: parent.id,
        title,
      });
    }

    const res = await callMcpTool(server, accessToken, "list_database_rows", {
      parentDocumentId: parent.id,
      sorts: [{ propertyId: "title", direction: "asc" }],
      limit: 1,
      offset: 1,
    });

    const data = parse(res);
    expect(data.total).toEqual(2);
    expect(data.rows.map((row) => row.title)).toEqual(["B"]);
  });

  it("does not return rows of a collection the user cannot read", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: null,
    });
    await buildDocument({
      teamId: user.teamId,
      collectionId: collection.id,
      title: "Secret row",
    });

    const res = await callMcpTool(server, accessToken, "list_database_rows", {
      collectionId: collection.id,
    });

    expect(res?.result?.isError).toBe(true);
    expect(JSON.stringify(res?.result?.content)).not.toContain("Secret row");
  });

  it("requires a collection or a parent document", async () => {
    const { accessToken } = await buildOAuthUser();
    const res = await callMcpTool(server, accessToken, "list_database_rows");
    expect(res?.result?.isError).toBe(true);
  });

  it("is available to a viewer of the collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.Read,
    });
    await buildDocument({ teamId: user.teamId, collectionId: collection.id });

    const res = await callMcpTool(server, accessToken, "list_database_rows", {
      collectionId: collection.id,
    });

    expect(res?.result?.isError).toBeFalsy();
    expect(parse(res).total).toEqual(1);
  });
});
