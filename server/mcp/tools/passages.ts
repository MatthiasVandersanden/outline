import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { createContext } from "@server/context";
import { Collection, Document, SearchQuery } from "@server/models";
import { SearchQuerySource } from "@server/models/SearchQuery";
import { authorize } from "@server/policies";
import { EmbeddingClient } from "@server/utils/EmbeddingClient";
import { SemanticIndex } from "@server/utils/SemanticIndex";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import {
  buildAPIContext,
  error,
  getActorFromContext,
  getBreadcrumbsForDocuments,
  optionalString,
  pathToUrl,
  success,
  withTracing,
} from "../util";
import { presentDocument } from "./documents";

/**
 * Registers the semantic passage search tool, when an embedding server is
 * configured and the token may search documents.
 *
 * @param server - the MCP server to register on.
 * @param scopes - the OAuth scopes granted to the access token.
 */
export function passageTools(server: McpServer, scopes: string[]) {
  if (
    !EmbeddingClient.isConfigured ||
    !AuthenticationHelper.canAccess("documents.search", scopes)
  ) {
    return;
  }

  server.registerTool(
    "search_passages",
    {
      title: "Search passages",
      description:
        "Finds the passages of documents, comments and database property values that best answer a question, by meaning as well as by keywords, in any language. Returns the matching text with its document, section heading and a link to the section, so a question can often be answered without fetching whole documents. Prefer this over list_documents to answer questions from the knowledge base; use list_documents to find documents by title or to list them.",
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      inputSchema: z.object({
        query: z
          .string()
          .trim()
          .min(1)
          .describe(
            "A question or a description of the information to find, in natural language."
          ),
        collectionId: optionalString().describe(
          "A collection ID to limit the search to."
        ),
        includeArchived: z
          .boolean()
          .optional()
          .describe(
            "Whether to include archived documents. Defaults to false, as archived documents are usually outdated."
          ),
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe(
            "The maximum number of passages to return. Defaults to 10, max 50."
          ),
      }),
    },
    withTracing("search_passages", async (input, extra) => {
      try {
        const user = getActorFromContext(extra);

        if (!(await SemanticIndex.isAvailable())) {
          return error(
            "Semantic search is not available. The database needs the pgvector extension. Use list_documents instead."
          );
        }

        // The input may be a urlId, so the id of the loaded model is used.
        let collectionId: string | undefined;
        if (input.collectionId) {
          const collection = await Collection.findByPk(input.collectionId, {
            userId: user.id,
          });
          authorize(user, "readDocument", collection);
          collectionId = collection.id;
        }

        const startedAt = Date.now();
        const passages = await SemanticIndex.search(user, {
          query: input.query,
          collectionId,
          includeArchived: input.includeArchived,
          limit: input.limit ?? 10,
        });
        const duration = Date.now() - startedAt;

        const documentIds = [...new Set(passages.map((p) => p.documentId))];
        const documents = documentIds.length
          ? await Document.findAllWithCtx(createContext({ user }), {
              includeDrafts: true,
              where: { id: documentIds },
            })
          : [];

        const presentedById = new Map<string, Record<string, unknown>>();
        const [breadcrumbs] = await Promise.all([
          getBreadcrumbsForDocuments(buildAPIContext(extra), documents),
          ...documents.map(async (document) => {
            presentedById.set(
              document.id,
              pathToUrl(
                user.team,
                await presentDocument(document, {
                  includeData: false,
                  includeText: false,
                })
              )
            );
          }),
          SearchQuery.record({
            userId: user.id,
            teamId: user.teamId,
            source: SearchQuerySource.MCP,
            query: input.query,
            results: passages.length,
            duration,
          }),
        ]);

        const results = passages.flatMap((passage) => {
          const document = presentedById.get(passage.documentId);
          if (!document) {
            return [];
          }
          const breadcrumb = breadcrumbs.get(passage.documentId);
          const url =
            typeof document.url === "string" && passage.anchor
              ? `${document.url}#${passage.anchor}`
              : document.url;
          return [
            {
              document,
              ...(breadcrumb !== undefined && { breadcrumb }),
              passage: {
                source: passage.source,
                ...(passage.sourceId && { commentId: passage.sourceId }),
                heading: passage.heading,
                anchor: passage.anchor,
                url,
                text: passage.text,
              },
              score: Number(passage.score.toFixed(4)),
            },
          ];
        });

        return success(results);
      } catch (err) {
        return error(err);
      }
    })
  );
}
