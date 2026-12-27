import { PropertyType } from "@shared/types";
import type { PropertyDefinition } from "@shared/types";
import { Collection, Document } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildDraftDocument,
  buildUser,
} from "@server/test/factories";
import AssignUniqueIdsTask from "./AssignUniqueIdsTask";

const uniqueId: PropertyDefinition = {
  id: "uid",
  name: "ID",
  type: PropertyType.UniqueId,
  prefix: "DOC",
};

describe("unique ID properties", () => {
  it("numbers documents as they are published", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: [uniqueId],
    });

    const first = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const second = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    expect(first.properties?.uid).toBe(1);
    expect(second.properties?.uid).toBe(2);
  });

  it("does not number drafts until they are published", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: [uniqueId],
    });
    const draft = await buildDraftDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    expect(draft.properties?.uid).toBeUndefined();

    draft.publishedAt = new Date();
    await draft.save();
    expect(draft.properties?.uid).toBe(1);
  });

  it("never copies a number to a new document", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      propertyDefinitions: [uniqueId],
    });
    const copy = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      properties: { uid: 1, other: "kept" },
    });

    expect(copy.properties).toEqual({ uid: 1, other: "kept" });
    const next = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      properties: { uid: 1 },
    });
    expect(next.properties?.uid).toBe(2);
  });

  it("gives out each number once when called at the same time", async () => {
    const collection = await buildCollection();
    const numbers = await Promise.all(
      Array.from({ length: 10 }, () =>
        Collection.nextPropertyNumber(collection.id, "uid")
      )
    );
    expect([...numbers].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it("numbers the existing documents when the property is added", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const older = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const newer = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const updatedAt = older.updatedAt;

    collection.propertyDefinitions = [uniqueId];
    await collection.save();
    await new AssignUniqueIdsTask().perform({ collectionId: collection.id });
    await new AssignUniqueIdsTask().perform({ collectionId: collection.id });

    const [a, b] = await Promise.all([
      Document.findByPk(older.id, { rejectOnEmpty: true }),
      Document.findByPk(newer.id, { rejectOnEmpty: true }),
    ]);
    expect([a.properties?.uid, b.properties?.uid].sort()).toEqual([1, 2]);
    expect(a.updatedAt).toEqual(updatedAt);
  });
});
