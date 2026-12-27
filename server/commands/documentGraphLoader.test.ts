import { GraphEdgeType, PropertyType } from "@shared/types";
import {
  buildCollection,
  buildDocument,
  buildRelationship,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import { documentGraphLoader } from "./documentGraphLoader";

async function setup() {
  const team = await buildTeam();
  const user = await buildUser({ teamId: team.id });
  const collection = await buildCollection({
    userId: user.id,
    teamId: team.id,
  });
  const build = (overrides: Parameters<typeof buildDocument>[0] = {}) =>
    buildDocument({
      userId: user.id,
      teamId: team.id,
      collectionId: collection.id,
      ...overrides,
    });

  return { team, user, collection, build };
}

describe("documentGraphLoader", () => {
  it("returns link, parent and relation edges", async () => {
    const { user, collection, build } = await setup();
    collection.propertyDefinitions = [
      { id: "rel", name: "Related", type: PropertyType.Relation },
    ];
    await collection.save();

    const parent = await build();
    const child = await build({ parentDocumentId: parent.id });
    const other = await build({ properties: { rel: [parent.id] } });
    await buildRelationship({
      userId: user.id,
      documentId: other.id,
      reverseDocumentId: child.id,
    });

    const graph = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, { collectionId: collection.id })
    );

    expect(graph.truncated).toBe(false);
    expect(graph.nodes.map((node) => node.id).sort()).toEqual(
      [parent.id, child.id, other.id].sort()
    );
    expect(graph.edges).toContainEqual({
      source: child.id,
      target: parent.id,
      type: GraphEdgeType.Parent,
    });
    expect(graph.edges).toContainEqual({
      source: child.id,
      target: other.id,
      type: GraphEdgeType.Link,
    });
    expect(graph.edges).toContainEqual({
      source: other.id,
      target: parent.id,
      type: GraphEdgeType.Relation,
    });
    expect(graph.edges).toHaveLength(3);
  });

  it("leaves out documents of a private collection and edges to them", async () => {
    const { team, user, build } = await setup();
    const owner = await buildUser({ teamId: team.id });
    const secret = await buildCollection({
      userId: owner.id,
      teamId: team.id,
      permission: null,
    });
    const hidden = await buildDocument({
      userId: owner.id,
      teamId: team.id,
      collectionId: secret.id,
    });
    const visible = await build();
    await buildRelationship({
      userId: user.id,
      documentId: hidden.id,
      reverseDocumentId: visible.id,
    });

    const graph = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, {})
    );

    expect(graph.nodes.map((node) => node.id)).toEqual([visible.id]);
    expect(graph.edges).toEqual([]);

    const local = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, { documentId: visible.id, depth: 3 })
    );
    expect(local.nodes.map((node) => node.id)).toEqual([visible.id]);

    await expect(
      withContext(user, (ctx) =>
        documentGraphLoader(ctx, { documentId: hidden.id })
      )
    ).rejects.toThrow();
    await expect(
      withContext(user, (ctx) =>
        documentGraphLoader(ctx, { collectionId: secret.id })
      )
    ).rejects.toThrow();
  });

  it("reaches as far from a document as the depth allows", async () => {
    const { user, collection, build } = await setup();
    collection.propertyDefinitions = [
      { id: "rel", name: "Related", type: PropertyType.Relation },
    ];
    await collection.save();

    const center = await build();
    const linked = await build();
    const child = await build({ parentDocumentId: center.id });
    const relating = await build({ properties: { rel: [center.id] } });
    const far = await build();
    await build();
    await buildRelationship({
      userId: user.id,
      documentId: linked.id,
      reverseDocumentId: center.id,
    });
    await buildRelationship({
      userId: user.id,
      documentId: far.id,
      reverseDocumentId: linked.id,
    });

    const near = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, { documentId: center.id, depth: 1 })
    );
    expect(near.nodes.map((node) => node.id).sort()).toEqual(
      [center.id, linked.id, child.id, relating.id].sort()
    );

    const wide = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, { documentId: center.id, depth: 2 })
    );
    expect(wide.nodes.map((node) => node.id).sort()).toEqual(
      [center.id, linked.id, child.id, relating.id, far.id].sort()
    );
  });

  it("caps the number of documents", async () => {
    const { user, collection, build } = await setup();
    await build();
    await build();
    await build();

    const graph = await withContext(user, (ctx) =>
      documentGraphLoader(ctx, { collectionId: collection.id, limit: 2 })
    );

    expect(graph.nodes).toHaveLength(2);
    expect(graph.truncated).toBe(true);
  });
});
