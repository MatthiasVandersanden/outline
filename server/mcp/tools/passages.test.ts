import { http, HttpResponse } from "msw";
import { QueryTypes } from "sequelize";
import env from "@server/env";
import { sequelize } from "@server/storage/database";
import { buildCollection, buildDocument } from "@server/test/factories";
import { buildOAuthUser, callMcpTool } from "@server/test/McpHelper";
import { server as msw } from "@server/test/msw";
import { getTestServer } from "@server/test/support";
import { EmbeddingClient } from "@server/utils/EmbeddingClient";
import { SemanticIndex } from "@server/utils/SemanticIndex";

const server = getTestServer();
const embeddingsUrl = "http://ollama.test";

interface PassageResult {
  document: { id: string; title: string };
  passage: {
    source: string;
    heading: string | null;
    url: string;
    text: string;
  };
  score: number;
}

describe("search_passages", () => {
  let available = false;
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
    msw.use(
      http.post(`${embeddingsUrl}/api/embed`, async ({ request }) => {
        const body: unknown = await request.json();
        const input =
          typeof body === "object" && body !== null && "input" in body
            ? body.input
            : [];
        const texts = Array.isArray(input) ? input.map(String) : [];

        // Texts that mention "renewal" point one way, all others another.
        return HttpResponse.json({
          embeddings: texts.map((text) => {
            const vector = Array.from(
              { length: EmbeddingClient.dimensions },
              () => 0
            );
            vector[/renewal/i.test(text) ? 0 : 1] = 1;
            return vector;
          }),
        });
      })
    );
  });

  it("returns passages with their document and section link", async (ctx) => {
    if (!available) {
      ctx.skip();
    }
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Licenses",
      text: "Intro.\n\n## Renewal\n\nA renewal is invoiced in January.",
    });
    await SemanticIndex.indexDocument(document.id);

    const res = await callMcpTool(server, accessToken, "search_passages", {
      query: "When is a renewal invoiced?",
      limit: 1,
    });

    expect(res?.result?.isError).toBeFalsy();
    const content = res?.result?.content ?? [];
    expect(content).toHaveLength(1);
    const result: PassageResult = JSON.parse(content[0]?.text ?? "{}");
    expect(result.document.id).toEqual(document.id);
    expect(result.passage).toMatchObject({
      source: "document",
      heading: "Renewal",
      text: "A renewal is invoiced in January.",
    });
    expect(result.passage.url).toMatch(/^https?:\/\/.+#h-renewal$/);
  });
});
