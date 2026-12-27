import type { PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import { CollectionPermission } from "@shared/types";
import { PropertyValidation } from "@shared/validations";
import { Collection, Document, UserMembership } from "@server/models";
import MirrorRelationTask from "@server/queues/tasks/MirrorRelationTask";
import {
  buildCollection,
  buildDocument,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import type { User } from "@server/models";
import collectionPropertiesUpdater from "./collectionPropertiesUpdater";
import documentUpdater from "./documentUpdater";

const relationId = "rel1";

const fallback: PropertyDefinition = {
  id: relationId,
  name: "Author",
  type: PropertyType.Relation,
};

/**
 * Saves a new list of properties on a collection, the way the API does.
 *
 * @param user the user that makes the change.
 * @param collection the collection.
 * @param definitions the new list of properties.
 * @returns the collection as stored.
 */
async function saveDefinitions(
  user: User,
  collection: Collection,
  definitions: PropertyDefinition[]
) {
  await withContext(user, async (ctx) => {
    const current = await Collection.findByPkWithCtx(ctx, collection.id, {
      rejectOnEmpty: true,
    });
    current.propertyDefinitions = await collectionPropertiesUpdater(ctx, {
      collection: current,
      definitions,
    });
    await current.saveWithCtx(ctx);
  });
  return Collection.unscoped().findByPk(collection.id, { rejectOnEmpty: true });
}

/**
 * Sets the related documents of a document, the way the API does.
 *
 * @param user the user that makes the change.
 * @param document the document.
 * @param propertyId the id of the relation.
 * @param ids the ids of the related documents.
 */
async function relate(
  user: User,
  document: Document,
  propertyId: string,
  ids: string[]
) {
  await withContext(user, async (ctx) => {
    const current = await Document.findByPk(document.id, {
      transaction: ctx.transaction,
      rejectOnEmpty: true,
    });
    await documentUpdater(ctx, {
      document: current,
      properties: { [propertyId]: ids },
    });
  });
}

/**
 * Reads the related documents that a document has stored.
 *
 * @param document the document.
 * @param propertyId the id of the relation.
 * @returns the stored ids.
 */
async function stored(document: Document, propertyId: string) {
  const current = await Document.unscoped().findByPk(document.id, {
    paranoid: false,
    rejectOnEmpty: true,
  });
  return current.properties?.[propertyId] ?? [];
}

/**
 * Builds two collections of one team, with a document in each, and a two-way
 * relation from the first collection to the second.
 *
 * @returns the user, the collections, the documents and the paired property.
 */
async function buildPair() {
  const team = await buildTeam();
  const user = await buildUser({ teamId: team.id });
  const articles = await buildCollection({ teamId: team.id, userId: user.id });
  const authors = await buildCollection({ teamId: team.id, userId: user.id });
  const article = await buildDocument({
    teamId: team.id,
    userId: user.id,
    collectionId: articles.id,
  });
  const author = await buildDocument({
    teamId: team.id,
    userId: user.id,
    collectionId: authors.id,
  });
  const saved = await saveDefinitions(user, articles, [
    {
      id: relationId,
      name: "Author",
      type: PropertyType.Relation,
      relation: { collectionId: authors.id, twoWay: true },
    },
  ]);
  const pairing = saved.propertyDefinitions?.[0].relation?.pairedWith;
  if (!pairing) {
    throw new Error("The relation was not paired");
  }

  return { team, user, articles, authors, article, author, saved, pairing };
}

describe("collectionPropertiesUpdater", () => {
  it("should add the paired property to the related collection", async () => {
    const { articles, authors, saved, pairing } = await buildPair();
    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });
    const mirror = target.propertyDefinitions?.find(
      (item) => item.id === pairing.propertyId
    );

    expect(saved.propertyDefinitions?.[0].relation).toEqual({
      collectionId: authors.id,
      pairedWith: pairing,
    });
    expect(pairing.collectionId).toEqual(authors.id);
    expect(mirror?.type).toEqual(PropertyType.Relation);
    expect(mirror?.relation).toEqual({
      collectionId: articles.id,
      pairedWith: { collectionId: articles.id, propertyId: relationId },
    });
  });

  it("should ignore a pairing that the client sends", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const articles = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });
    const authors = await buildCollection({ teamId: team.id, userId: user.id });

    const saved = await saveDefinitions(user, articles, [
      {
        id: relationId,
        name: "Author",
        type: PropertyType.Relation,
        relation: {
          collectionId: authors.id,
          pairedWith: { collectionId: authors.id, propertyId: "forged" },
        },
      },
    ]);

    expect(saved.propertyDefinitions?.[0].relation).toEqual({
      collectionId: authors.id,
    });
  });

  it("should reject a collection that the user cannot read", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const articles = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });
    const other = await buildCollection();
    const secret = await buildCollection({ teamId: team.id, permission: null });

    for (const target of [other, secret]) {
      await expect(
        saveDefinitions(user, articles, [
          {
            id: relationId,
            name: "Author",
            type: PropertyType.Relation,
            relation: { collectionId: target.id },
          },
        ])
      ).rejects.toThrow("The related collection could not be found");
    }
  });

  it("should not pair a relation with its own collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const articles = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });

    await expect(
      saveDefinitions(user, articles, [
        {
          id: relationId,
          name: "See also",
          type: PropertyType.Relation,
          relation: { collectionId: articles.id, twoWay: true },
        },
      ])
    ).rejects.toThrow("cannot be shown on both sides");
  });

  it("should mirror existing values when a relation is paired", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const articles = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });
    const authors = await buildCollection({ teamId: team.id, userId: user.id });
    const article = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: articles.id,
    });
    const author = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: authors.id,
    });
    const definition = {
      id: relationId,
      name: "Author",
      type: PropertyType.Relation,
      relation: { collectionId: authors.id },
    };
    await saveDefinitions(user, articles, [definition]);
    await relate(user, article, relationId, [author.id]);

    const saved = await saveDefinitions(user, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: true } },
    ]);
    const pairing = saved.propertyDefinitions?.[0].relation?.pairedWith;

    // The values are mirrored by a task, not in the request.
    expect(await stored(author, pairing?.propertyId ?? "")).toEqual([]);
    await new MirrorRelationTask().perform({
      collectionId: articles.id,
      propertyId: relationId,
    });

    expect(await stored(author, pairing?.propertyId ?? "")).toEqual([
      article.id,
    ]);
  });

  it("should mirror the values of documents in the trash", async () => {
    const { user, articles, authors, article, author, saved, pairing } =
      await buildPair();
    const definition = saved.propertyDefinitions?.[0] ?? fallback;
    await saveDefinitions(user, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: false } },
    ]);
    await relate(user, article, relationId, [author.id]);
    await Document.unscoped().update(
      { deletedAt: new Date() },
      { where: { id: article.id }, hooks: false }
    );

    await saveDefinitions(user, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: true } },
    ]);
    await new MirrorRelationTask().perform({
      collectionId: articles.id,
      propertyId: relationId,
    });

    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
  });

  it("should skip, and not fail, when a related document is full", async () => {
    const { team, user, articles, authors, author, saved, pairing } =
      await buildPair();
    const definition = saved.propertyDefinitions?.[0] ?? fallback;
    await saveDefinitions(user, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: false } },
    ]);

    const ids: string[] = [];
    for (let index = 0; index <= PropertyValidation.maxItems; index++) {
      const article = await buildDocument({
        teamId: team.id,
        userId: user.id,
        collectionId: articles.id,
        properties: { [relationId]: [author.id] },
      });
      ids.push(article.id);
    }

    await saveDefinitions(user, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: true } },
    ]);
    await new MirrorRelationTask().perform({
      collectionId: articles.id,
      propertyId: relationId,
    });

    const mirrored = await stored(author, pairing.propertyId);
    expect(mirrored).toHaveLength(PropertyValidation.maxItems);
    expect(ids).toEqual(expect.arrayContaining([mirrored].flat()));
  });

  it("should use the same property when a pairing is switched on again", async () => {
    const { user, articles, authors, saved, pairing } = await buildPair();
    const definition = saved.propertyDefinitions?.[0] ?? fallback;

    for (let round = 0; round < 2; round++) {
      await saveDefinitions(user, articles, [
        {
          ...definition,
          relation: { collectionId: authors.id, twoWay: false },
        },
      ]);
      const next = await saveDefinitions(user, articles, [
        { ...definition, relation: { collectionId: authors.id, twoWay: true } },
      ]);
      expect(next.propertyDefinitions?.[0].relation?.pairedWith).toEqual(
        pairing
      );
    }

    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });
    expect(target.propertyDefinitions).toHaveLength(1);
    expect(target.propertyDefinitions?.[0].relation).toEqual({
      collectionId: articles.id,
      pairedWith: { collectionId: articles.id, propertyId: relationId },
    });
  });

  it("should not pair twice when the caller holds an old copy", async () => {
    const { user, articles, authors } = await buildPair();
    const before = await saveDefinitions(user, articles, []);

    // Two requests that both read the collection before either saved.
    const stale = await Collection.findByPk(articles.id, {
      rejectOnEmpty: true,
    });
    const relation = {
      id: relationId,
      name: "Author",
      type: PropertyType.Relation,
      relation: { collectionId: authors.id, twoWay: true },
    };
    await saveDefinitions(user, before, [relation]);
    await withContext(user, async (ctx) => {
      stale.propertyDefinitions = await collectionPropertiesUpdater(ctx, {
        collection: stale,
        definitions: [relation],
      });
      await stale.saveWithCtx(ctx);
    });

    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });
    expect(
      target.propertyDefinitions?.filter((item) => item.relation?.pairedWith)
    ).toHaveLength(1);
  });

  it("should leave a collection that the user cannot update as it is", async () => {
    const { team, articles, authors, article, author, saved, pairing } =
      await buildPair();
    const editor = await buildUser({ teamId: team.id });
    await Collection.unscoped().update(
      { permission: CollectionPermission.Read },
      { where: { id: authors.id } }
    );
    await UserMembership.create({
      collectionId: articles.id,
      userId: editor.id,
      permission: CollectionPermission.Admin,
      createdById: editor.id,
    });
    const definition = saved.propertyDefinitions?.[0] ?? fallback;

    const next = await saveDefinitions(editor, articles, [
      { ...definition, relation: { collectionId: authors.id, twoWay: false } },
    ]);
    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });

    expect(next.propertyDefinitions?.[0].relation).toEqual({
      collectionId: authors.id,
    });
    expect(target.propertyDefinitions?.[0].relation?.pairedWith).toEqual({
      collectionId: articles.id,
      propertyId: relationId,
    });

    // The side that was left alone no longer mirrors.
    await relate(editor, article, relationId, [author.id]);
    expect(await stored(author, pairing.propertyId)).toEqual([]);
  });

  it("should leave a one-way relation when a side is deleted", async () => {
    const { user, articles, authors, pairing } = await buildPair();

    await saveDefinitions(user, articles, []);
    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });

    expect(
      target.propertyDefinitions?.find((item) => item.id === pairing.propertyId)
        ?.relation
    ).toEqual({ collectionId: articles.id });
  });

  it("should end the pairing when it is switched off", async () => {
    const { user, articles, authors, saved, pairing } = await buildPair();

    const next = await saveDefinitions(user, articles, [
      {
        ...(saved.propertyDefinitions?.[0] ?? {
          id: relationId,
          name: "Author",
          type: PropertyType.Relation,
        }),
        relation: { collectionId: authors.id, twoWay: false },
      },
    ]);
    const target = await Collection.unscoped().findByPk(authors.id, {
      rejectOnEmpty: true,
    });

    expect(next.propertyDefinitions?.[0].relation).toEqual({
      collectionId: authors.id,
    });
    expect(
      target.propertyDefinitions?.find((item) => item.id === pairing.propertyId)
        ?.relation?.pairedWith
    ).toBeUndefined();
  });
});
