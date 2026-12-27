import type { PropertyDefinition } from "@shared/types";
import { CollectionPermission, PropertyType } from "@shared/types";
import { PropertyValidation } from "@shared/validations";
import { Collection, Document } from "@server/models";
import type { User } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import collectionPropertiesUpdater from "./collectionPropertiesUpdater";
import documentMover from "./documentMover";
import documentPermanentDeleter from "./documentPermanentDeleter";
import documentUpdater from "./documentUpdater";

const relationId = "rel1";
const noteId = "note1";
const missing = "5f8f8c44-9d0e-4b1c-8d3a-0f5f6f7a8b9c";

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
 * Sets property values of a document, the way the API does.
 *
 * @param user the user that makes the change.
 * @param document the document, loaded again unless `isStale` is set.
 * @param properties the values to set, by property id.
 * @param isStale whether the given instance is used as it is.
 */
async function setProperties(
  user: User,
  document: Document,
  properties: Record<string, unknown>,
  isStale = false
) {
  await withContext(user, async (ctx) => {
    const current = isStale
      ? document
      : await Document.unscoped().findByPk(document.id, {
          transaction: ctx.transaction,
          rejectOnEmpty: true,
        });
    await documentUpdater(ctx, { document: current, properties });
  });
}

/**
 * Reads a property value that a document has stored.
 *
 * @param document the document.
 * @param propertyId the id of the property.
 * @returns the stored value, an empty list if there is none.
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
 * relation from the first collection to the second. The second collection
 * has a text property too.
 *
 * @returns the user, the collections, the documents and the paired property.
 */
async function buildPair() {
  const team = await buildTeam();
  const user = await buildUser({ teamId: team.id });
  const articles = await buildCollection({ teamId: team.id, userId: user.id });
  const authors = await buildCollection({
    teamId: team.id,
    userId: user.id,
    propertyDefinitions: [
      { id: noteId, name: "Note", type: PropertyType.Text },
    ],
  });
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

  return { team, user, articles, authors, article, author, pairing };
}

describe("documentRelationsSyncer", () => {
  it("should add and remove the document on the other side", async () => {
    const { user, article, author, pairing } = await buildPair();

    await setProperties(user, article, { [relationId]: [author.id] });
    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
    expect(await stored(article, relationId)).toEqual([author.id]);

    await setProperties(user, article, { [relationId]: [] });
    expect(await stored(author, pairing.propertyId)).toEqual([]);
  });

  it("should sync from the paired side too", async () => {
    const { user, article, author, pairing } = await buildPair();

    await setProperties(user, author, { [pairing.propertyId]: [article.id] });
    expect(await stored(article, relationId)).toEqual([author.id]);

    await setProperties(user, author, { [pairing.propertyId]: [] });
    expect(await stored(article, relationId)).toEqual([]);
  });

  it("should not mark the related document as edited", async () => {
    const { user, article, author } = await buildPair();
    const before = await Document.unscoped().findByPk(author.id, {
      rejectOnEmpty: true,
    });

    await setProperties(user, article, { [relationId]: [author.id] });
    const after = await Document.unscoped().findByPk(author.id, {
      rejectOnEmpty: true,
    });

    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it("should keep a document in the trash in step", async () => {
    const { user, article, author, pairing } = await buildPair();
    await setProperties(user, article, { [relationId]: [author.id] });
    await Document.unscoped().update(
      { deletedAt: new Date() },
      { where: { id: author.id }, hooks: false }
    );

    await setProperties(user, article, { [relationId]: [] });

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

    for (const id of [sibling.id, foreign.id, missing]) {
      await expect(
        setProperties(user, article, { [relationId]: [id] })
      ).rejects.toThrow("Author has an item that is not allowed");
    }
    expect(await stored(article, relationId)).toEqual([]);
  });

  it("should reject a document that the user cannot read, like one that does not exist", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const owner = await buildUser({ teamId: team.id });
    const open = await buildCollection({
      teamId: team.id,
      userId: user.id,
      propertyDefinitions: [
        { id: relationId, name: "Related", type: PropertyType.Relation },
      ],
    });
    const hidden = await buildCollection({
      teamId: team.id,
      userId: owner.id,
      permission: null,
    });
    const document = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: open.id,
    });
    const secret = await buildDocument({
      teamId: team.id,
      userId: owner.id,
      collectionId: hidden.id,
    });
    const errors: string[] = [];

    for (const id of [secret.id, missing]) {
      try {
        await setProperties(user, document, { [relationId]: [id] });
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    expect(errors).toEqual([
      "Related has an item that is not allowed",
      "Related has an item that is not allowed",
    ]);
    expect(await stored(document, relationId)).toEqual([]);

    // The owner of the hidden collection can read the document.
    await setProperties(owner, document, { [relationId]: [secret.id] });
    expect(await stored(document, relationId)).toEqual([secret.id]);
  });

  it("should mirror into a document that the user can only read", async () => {
    const { team, articles, authors, article, author, pairing } =
      await buildPair();
    const reader = await buildUser({ teamId: team.id });
    await Collection.unscoped().update(
      { permission: CollectionPermission.Read },
      { where: { id: authors.id } }
    );
    await Collection.unscoped().update(
      { permission: CollectionPermission.ReadWrite },
      { where: { id: articles.id } }
    );

    await setProperties(reader, article, { [relationId]: [author.id] });

    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
  });

  it("should not undo a mirrored value when an older copy is saved", async () => {
    const { user, article, author, pairing } = await buildPair();
    const stale = await Document.unscoped().findByPk(author.id, {
      rejectOnEmpty: true,
    });

    await setProperties(user, article, { [relationId]: [author.id] });
    await setProperties(user, stale, { [noteId]: "Hello" }, true);

    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
    expect(await stored(author, noteId)).toEqual("Hello");
  });

  it("should refuse a change that does not fit on the other side", async () => {
    const { team, user, articles, author, pairing } = await buildPair();
    const ids: string[] = [];
    for (let index = 0; index < PropertyValidation.maxItems; index++) {
      const full = await buildDocument({
        teamId: team.id,
        userId: user.id,
        collectionId: articles.id,
      });
      ids.push(full.id);
    }
    await setProperties(user, author, { [pairing.propertyId]: ids });
    const extra = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: articles.id,
    });

    await expect(
      setProperties(user, extra, { [relationId]: [author.id] })
    ).rejects.toThrow("has the most items that a relation can have");

    expect(await stored(extra, relationId)).toEqual([]);
    expect(await stored(author, pairing.propertyId)).toHaveLength(
      PropertyValidation.maxItems
    );
  });

  it("should take a document that moves to another collection out of the relation", async () => {
    const { team, user, article, author, pairing } = await buildPair();
    const elsewhere = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });
    await setProperties(user, article, { [relationId]: [author.id] });

    const current = await Document.findByPk(article.id, {
      rejectOnEmpty: true,
    });
    await withContext(user, (ctx) =>
      documentMover(ctx, { document: current, collectionId: elsewhere.id })
    );

    expect(await stored(author, pairing.propertyId)).toEqual([]);
    expect(await stored(article, relationId)).toEqual([]);
  });

  it("should take a nested document that moves along out of the relation", async () => {
    const { team, user, articles, article, author, pairing } =
      await buildPair();
    const elsewhere = await buildCollection({
      teamId: team.id,
      userId: user.id,
    });
    const child = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: articles.id,
      parentDocumentId: article.id,
    });
    await setProperties(user, child, { [relationId]: [author.id] });

    const current = await Document.findByPk(article.id, {
      rejectOnEmpty: true,
    });
    await withContext(user, (ctx) =>
      documentMover(ctx, { document: current, collectionId: elsewhere.id })
    );

    expect(await stored(author, pairing.propertyId)).toEqual([]);
    expect(await stored(child, relationId)).toEqual([]);
  });

  it("should take a document that is deleted for good out of the relation", async () => {
    const { user, article, author, pairing } = await buildPair();
    await setProperties(user, article, { [relationId]: [author.id] });
    await Document.unscoped().update(
      { deletedAt: new Date() },
      { where: { id: article.id }, hooks: false }
    );
    const deleted = await Document.unscoped().findByPk(article.id, {
      paranoid: false,
      rejectOnEmpty: true,
    });

    expect(await documentPermanentDeleter([deleted])).toEqual(1);

    expect(await stored(author, pairing.propertyId)).toEqual([]);
  });

  it("should refuse a change of the properties of a locked document", async () => {
    const { user, author } = await buildPair();
    await Document.unscoped().update(
      { lockedAt: new Date(), lockedById: user.id },
      { where: { id: author.id }, hooks: false }
    );

    await expect(
      setProperties(user, author, { [noteId]: "Hello" })
    ).rejects.toThrow("The document is locked");
    expect(await stored(author, noteId)).toEqual([]);
  });

  it("should mirror into a locked document", async () => {
    const { user, article, author, pairing } = await buildPair();
    await Document.unscoped().update(
      { lockedAt: new Date(), lockedById: user.id },
      { where: { id: author.id }, hooks: false }
    );

    await setProperties(user, article, { [relationId]: [author.id] });

    expect(await stored(author, pairing.propertyId)).toEqual([article.id]);
  });
});
