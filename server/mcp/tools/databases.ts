import { z } from "zod";
import { Op } from "sequelize";
import type { McpServer } from "@modelcontextprotocol/server";
import { ValidationError } from "@server/errors";
import { Collection, Document } from "@server/models";
import { authorize } from "@server/policies";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import type { DatabaseRow } from "@shared/types";
import { FilterOperator } from "@shared/types";
import { applyView } from "@shared/utils/properties";
import {
  error,
  success,
  buildAPIContext,
  optionalString,
  pathToUrl,
  withTracing,
} from "../util";

/** The most documents that are loaded to filter and sort in one call. */
const maxRows = 1000;

/** A document as a row of a database. */
interface Row extends DatabaseRow {
  /** The document that the row is. */
  document: Document;
}

/**
 * Registers database-related MCP tools on the given server, filtered by the
 * OAuth scopes granted to the current token. A database is a view of the
 * documents of a collection, with the properties of the collection as columns.
 *
 * @param server - the MCP server instance to register on.
 * @param scopes - the OAuth scopes granted to the access token.
 */
export function databaseTools(server: McpServer, scopes: string[]) {
  if (AuthenticationHelper.canAccess("documents.list", scopes)) {
    server.registerTool(
      "list_database_rows",
      {
        title: "List database rows",
        description:
          'Lists the rows of a database: the published documents of a collection, or only those nested directly under one document, each with its property values. Returns the property definitions (the columns), the total number of matching rows, and the rows. Only the 1000 most recently updated documents are read: when there are more, truncated is true, and total and the rows cover those 1000 only. Narrow the result with parentDocumentId in that case. Values are stored by property id; a select value is an option id that the definitions name. Formula and rollup values are calculated in the app and are not included. Optionally filter and sort by property, by "title", "createdAt" or "updatedAt". Add a row with create_document and its properties parameter, change one with update_document.',
        annotations: {
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
          readOnlyHint: true,
        },
        inputSchema: z.object({
          collectionId: optionalString().describe(
            "The collection whose documents are the rows. Required if parentDocumentId is not provided."
          ),
          parentDocumentId: optionalString().describe(
            "The document that holds the database. Only the documents nested directly under it are returned."
          ),
          filters: z
            .array(
              z.object({
                propertyId: z
                  .string()
                  .describe(
                    'The id of the property, or "title", "createdAt" or "updatedAt".'
                  ),
                operator: z.enum(FilterOperator),
                value: z
                  .string()
                  .optional()
                  .describe(
                    "The value to compare with: text, a number, a date as YYYY-MM-DD, or the id of an option or user. Not used by isEmpty, isNotEmpty, checked and unchecked."
                  ),
              })
            )
            .max(20)
            .optional()
            .describe("Conditions that a row must match, all of them."),
          sorts: z
            .array(
              z.object({
                propertyId: z
                  .string()
                  .describe(
                    'The id of the property, or "title", "createdAt" or "updatedAt".'
                  ),
                direction: z.enum(["asc", "desc"]),
              })
            )
            .max(5)
            .optional()
            .describe(
              "The sort levels, most important first. Defaults to the most recently updated first."
            ),
          offset: z.coerce
            .number()
            .int()
            .min(0)
            .optional()
            .describe("The pagination offset. Defaults to 0."),
          limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .describe(
              "The maximum number of rows to return. Defaults to 50, max 100."
            ),
        }),
      },
      withTracing("list_database_rows", async (input, extra) => {
        try {
          const ctx = buildAPIContext(extra);
          const { user } = ctx.auth;
          let { collectionId } = input;

          // The inputs may be urlIds, so the ids of the loaded models are used.
          let parentDocumentId: string | undefined;

          if (input.parentDocumentId) {
            const parent = await Document.findByPk(input.parentDocumentId, {
              userId: user.id,
              rejectOnEmpty: true,
            });
            authorize(user, "read", parent);
            parentDocumentId = parent.id;
            collectionId = parent.collectionId ?? undefined;
          }
          if (!collectionId) {
            throw ValidationError(
              "Either collectionId or the parentDocumentId of a document in a collection is required"
            );
          }

          const collection = await Collection.findByPk(collectionId, {
            userId: user.id,
            rejectOnEmpty: true,
          });
          authorize(user, "readDocument", collection);

          const documents = await Document.findAllWithCtx(ctx, {
            where: {
              teamId: user.teamId,
              collectionId: collection.id,
              archivedAt: { [Op.eq]: null },
              ...(parentDocumentId ? { parentDocumentId } : {}),
            },
            order: [["updatedAt", "DESC"]],
            limit: maxRows + 1,

            // The rows show no view data, so it is not loaded.
            includeViews: false,
          });
          const isTruncated = documents.length > maxRows;

          const definitions = collection.propertyDefinitions ?? [];
          const rows = applyView(
            documents.slice(0, maxRows).map((document): Row => ({
              id: document.id,
              title: document.title,
              createdAt: document.createdAt.toISOString(),
              updatedAt: document.updatedAt.toISOString(),
              properties: document.properties ?? {},
              document,
            })),
            definitions,
            { filters: input.filters ?? [], sorts: input.sorts ?? [] }
          );
          const offset = input.offset ?? 0;

          return success({
            collectionId: collection.id,
            propertyDefinitions: definitions,
            total: rows.length,
            truncated: isTruncated,
            rows: rows
              .slice(offset, offset + (input.limit ?? 50))
              .map(({ document, ...row }) =>
                pathToUrl(user.team, {
                  ...row,
                  url: document.path,
                  parentDocumentId: document.parentDocumentId,
                  tags: document.tags ?? [],
                })
              ),
          });
        } catch (message) {
          return error(message);
        }
      })
    );
  }
}
