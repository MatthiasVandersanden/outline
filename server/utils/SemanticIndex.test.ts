import { http, HttpResponse } from "msw";
import { QueryTypes } from "sequelize";
import { PropertyType } from "@shared/types";
import env from "@server/env";
import { Comment } from "@server/models";
import { sequelize } from "@server/storage/database";
import {
  buildCollection,
  buildDocument,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { server } from "@server/test/msw";
import { EmbeddingClient } from "./EmbeddingClient";
import { SemanticIndex } from "./SemanticIndex";

const embeddingsUrl = "http://ollama.test";

/**
 * A deterministic stand-in for the embedding model: a normalized bag of words,
 * so that texts sharing words are near each other.
 *
 * @param text the text to embed.
 * @returns the embedding.
 */
function fakeEmbedding(text: string): number[] {
  const vector = Array.from({ length: EmbeddingClient.dimensions }, () => 0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    let hash = 0;
    for (const char of word) {
      hash = (hash * 31 + char.charCodeAt(0)) % EmbeddingClient.dimensions;
    }
    vector[hash] += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

describe("SemanticIndex", () => {
  let available = false;
  let embedded: string[] = [];
  const previousUrl = env.EMBEDDINGS_URL;

  beforeAll(async () => {
    const [row] = await sequelize.query<{ chunks: string | null }>(
      `SELECT to_regclass('document_chunks')::text AS chunks`,
      { type: QueryTypes.SELECT }
    );
    available = !!row?.chunks;
    env.EMBEDDINGS_URL = embeddingsUrl;
  });

  afterAll(() => {
    env.EMBEDDINGS_URL = previousUrl;
  });

  beforeEach(() => {
    embedded = [];
    server.use(
      http.post(`${embeddingsUrl}/api/embed`, async ({ request }) => {
        const body: unknown = await request.json();
        const input =
          typeof body === "object" && body !== null && "input" in body
            ? body.input
            : [];
        const texts = Array.isArray(input) ? input.map(String) : [];
        embedded.push(...texts);
        return HttpResponse.json({ embeddings: texts.map(fakeEmbedding) });
      })
    );
  });

  it("indexes content, comments and properties and finds passages", async (ctx) => {
    if (!available) {
      ctx.skip();
    }
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id, name: "Jan Peeters" });
    const collection = await buildCollection({
      teamId: team.id,
      userId: user.id,
      propertyDefinitions: [
        {
          id: "status",
          name: "Status",
          type: PropertyType.Select,
          options: [{ id: "active", name: "Active", color: "#00ff00" }],
        },
      ],
    });
    const document = await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: collection.id,
      title: "Licenses",
      text: "Overview of our licenses.\n\n## Renewal\n\nA renewal of a subscription is invoiced yearly in January.\n\n## Transfers\n\nA license transfer needs approval from the supplier.",
      properties: { status: "active" },
    });
    await buildDocument({
      teamId: team.id,
      userId: user.id,
      collectionId: collection.id,
      title: "Holidays",
      text: "The office is closed between Christmas and New Year.",
    });
    await Comment.create({
      documentId: document.id,
      createdById: user.id,
      data: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Ask finance before a refund." }],
          },
        ],
      },
    });

    await SemanticIndex.indexDocument(document.id);

    const chunks = await sequelize.query<{ source: string; heading: string }>(
      `SELECT "source", "heading" FROM document_chunks WHERE "documentId" = :id ORDER BY "position"`,
      { replacements: { id: document.id }, type: QueryTypes.SELECT }
    );
    expect(chunks.map((c) => [c.source, c.heading])).toEqual([
      ["document", null],
      ["document", "Renewal"],
      ["document", "Transfers"],
      ["comment", "Comment by Jan Peeters"],
      ["properties", "Properties"],
    ]);

    const passages = await SemanticIndex.search(user, {
      query: "when is the subscription renewal invoiced",
    });
    expect(passages[0]).toMatchObject({
      documentId: document.id,
      heading: "Renewal",
      anchor: "h-renewal",
    });

    const refund = await SemanticIndex.search(user, { query: "refund" });
    expect(refund[0]).toMatchObject({ source: "comment" });

    const status = await SemanticIndex.search(user, {
      query: "status active",
    });
    expect(status[0]).toMatchObject({ source: "properties" });
  });

  it("only embeds chunks that changed", async (ctx) => {
    if (!available) {
      ctx.skip();
    }
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      title: "Process",
      text: "## One\n\nFirst step.\n\n## Two\n\nSecond step.",
    });

    await SemanticIndex.indexDocument(document.id);
    expect(embedded).toHaveLength(2);

    embedded = [];
    document.content = null;
    document.text = "## One\n\nFirst step.\n\n## Two\n\nSecond step, changed.";
    await document.save();
    await SemanticIndex.indexDocument(document.id);

    expect(embedded).toEqual(["Process\nTwo\n\nSecond step, changed."]);
  });

  it("does not return passages of documents the user cannot read", async (ctx) => {
    if (!available) {
      ctx.skip();
    }
    const team = await buildTeam();
    const owner = await buildUser({ teamId: team.id });
    const other = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      teamId: team.id,
      userId: owner.id,
      permission: null,
    });
    const document = await buildDocument({
      teamId: team.id,
      userId: owner.id,
      collectionId: collection.id,
      title: "Salaries",
      text: "The salary review happens in March.",
    });
    await SemanticIndex.indexDocument(document.id);

    const ownerResults = await SemanticIndex.search(owner, {
      query: "salary review",
    });
    expect(ownerResults.map((p) => p.documentId)).toContain(document.id);

    const otherResults = await SemanticIndex.search(other, {
      query: "salary review",
    });
    expect(otherResults).toEqual([]);
  });

  it("finds documents whose index is missing or out of date", async (ctx) => {
    if (!available) {
      ctx.skip();
    }
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "Some text",
    });

    expect(await SemanticIndex.findStaleDocumentIds(10000)).toContain(
      document.id
    );

    await SemanticIndex.indexDocument(document.id);
    expect(await SemanticIndex.findStaleDocumentIds(10000)).not.toContain(
      document.id
    );

    await Comment.create({
      documentId: document.id,
      createdById: user.id,
      data: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "New" }] },
        ],
      },
    });
    expect(await SemanticIndex.findStaleDocumentIds(10000)).toContain(
      document.id
    );
  });
});
