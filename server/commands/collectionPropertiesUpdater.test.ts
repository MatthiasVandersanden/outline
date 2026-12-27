import type { PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import { Collection, Document } from "@server/models";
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

    expect(await stored(author, pairing?.propertyId ?? "")).toEqual([
      article.id,
    ]);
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

describe("documentRelationsSyncer", () => {
  it("should add and remove the document on the other side", async () => {
    const { user, article, author, pairing } = await buildPair();

    await relate(user, article, relationId, [author.id]);
    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
    expect(await stored(article, relationId)).toEqual([author.id]);

    await relate(user, article, relationId, []);
    expect(await stored(author, pairing.propertyId)).toEqual([]);
  });

  it("should sync from the paired side too", async () => {
    const { user, article, author, pairing } = await buildPair();

    await relate(user, author, pairing.propertyId, [article.id]);
    expect(await stored(article, relationId)).toEqual([author.id]);

    await relate(user, author, pairing.propertyId, []);
    expect(await stored(article, relationId)).toEqual([]);
  });

  it("should not mark the related document as edited", async () => {
    const { user, article, author } = await buildPair();
    const before = await Document.unscoped().findByPk(author.id, {
      rejectOnEmpty: true,
    });

    await relate(user, article, relationId, [author.id]);
    const after = await Document.unscoped().findByPk(author.id, {
      rejectOnEmpty: true,
    });

    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it("should keep a document in the trash in step", async () => {
    const { user, article, author, pairing } = await buildPair();
    await relate(user, article, relationId, [author.id]);
    await Document.unscoped().update(
      { deletedAt: new Date() },
      { where: { id: author.id }, hooks: false }
    );

    await relate(user, article, relationId, []);

    expect(await stored(author, pairing.propertyId)).toEqual([]);
  });

  it("should reject documents outside the related collection", async () => {
    const { team, user, articles, article } = await buildPair();
    const sibling = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: articles.id,
    });
    const foreign = await buildDocument();
    const missing = "5f8f8c44-9d0e-4b1c-8d3a-0f5f6f7a8b9c";

    for (const id of [sibling.id, foreign.id, missing]) {
      await expect(relate(user, article, relationId, [id])).rejects.toThrow(
        "Author has an item that is not allowed"
      );
    }
    expect(await stored(article, relationId)).toEqual([]);
  });
});
