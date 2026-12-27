import { randomUUID } from "node:crypto";
import { difference } from "es-toolkit";
import { z } from "zod";
import { Sequelize, Op, type WhereOptions } from "sequelize";
import type { McpServer } from "@modelcontextprotocol/server";
import collectionPropertiesUpdater from "@server/commands/collectionPropertiesUpdater";
import { ValidationError } from "@server/errors";
import { Collection, Team } from "@server/models";
import { buildWhere } from "@server/models/helpers/Filters";
import { CollectionsUpdateSchema } from "@server/routes/api/collections/schema";
import { sequelize } from "@server/storage/database";
import { authorize, can } from "@server/policies";
import { presentCollection as presentCollectionBase } from "@server/presenters";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import { colorPalette } from "@shared/constants";
import type { PropertyDefinition } from "@shared/types";
import { PropertyType, RollupAggregate } from "@shared/types";
import { UrlHelper } from "@shared/utils/UrlHelper";
import {
  CollectionValidation,
  DeprecationValidation,
} from "@shared/validations";

import {
  authorizeScope,
  success,
  error,
  getActorFromContext,
  buildAPIContext,
  getPublicShareUrlsForCollections,
  optionalString,
  pathToUrl,
  withTracing,
} from "../util";

const propertiesInput = z
  .array(
    z.object({
      id: optionalString().describe(
        "The id of an existing property. Omit to add a new property."
      ),
      name: z.string().describe("The name of the property."),
      type: z
        .enum(PropertyType)
        .describe(
          "The type of the property. The type of an existing property cannot be changed to or from uniqueId."
        ),
      options: z
        .array(
          z.object({
            id: optionalString().describe(
              "The id of an existing option. Omit to add a new option."
            ),
            name: z.string().describe("The name of the option."),
            color: optionalString().describe(
              "The hex color of the option. A color is picked when omitted."
            ),
          })
        )
        .optional()
        .describe("The choices of a select or multiSelect property."),
      formula: optionalString().describe(
        'The expression of a formula property, e.g. round(prop("Words") / 200).'
      ),
      prefix: optionalString().describe(
        'The text before the number of a uniqueId property, e.g. "KB".'
      ),
      relation: z
        .object({
          collectionId: optionalString().describe(
            "The id of the collection whose documents can be related. Omit to allow any document."
          ),
          twoWay: z
            .boolean()
            .optional()
            .describe(
              "True to also show the relation on the related documents, as a paired property of the related collection. False ends the pairing."
            ),
        })
        .optional()
        .describe("The configuration of a relation property."),
      rollup: z
        .object({
          relationId: z
            .string()
            .describe("The id of the relation property to follow."),
          propertyId: z
            .string()
            .nullable()
            .describe(
              "The id of the property of the related documents to combine, null to count the documents."
            ),
          aggregate: z.enum(RollupAggregate),
        })
        .optional()
        .describe("The configuration of a rollup property."),
    })
  )
  .optional()
  .describe(
    "The complete list of properties that the documents of the collection can have, replacing the existing list. These are the columns of the databases in the collection. Read the current list from propertyDefinitions in list_collections first and send it back with your changes: a property that is left out is removed and its values are no longer shown."
  );

/**
 * Makes an id for a property or an option, the way the app does.
 *
 * @returns a short random id.
 */
function propertyId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 10);
}

/**
 * Turns the properties given to a tool into property definitions: new
 * properties and options get an id, and the result passes the same checks as
 * the REST API.
 *
 * @param input - the properties as given to the tool.
 * @returns the definitions to store.
 * @throws {ValidationError} if a definition is not valid.
 */
function toPropertyDefinitions(
  input: NonNullable<z.infer<typeof propertiesInput>>
): PropertyDefinition[] {
  const definitions = input.map((property) => ({
    ...property,
    id: property.id ?? propertyId(),
    options: property.options?.map((option, index) => ({
      ...option,
      id: option.id ?? propertyId(),
      color: option.color ?? colorPalette[index % colorPalette.length],
    })),
  }));

  const result =
    CollectionsUpdateSchema.shape.body.shape.propertyDefinitions.safeParse(
      definitions
    );
  if (!result.success) {
    const [issue] = result.error.issues;
    throw ValidationError(
      `properties${issue.path.length ? `.${issue.path.join(".")}` : ""}: ${issue.message}`
    );
  }
  return result.data ?? [];
}

/**
 * Presents a collection for a tool response. Includes a markdown description
 * instead of ProseMirror JSON so that MCP consumers (typically AI agents) can
 * read it directly.
 *
 * @param collection - the collection to present.
 * @returns the presented collection object.
 */
export async function presentCollection(collection: Collection) {
  return {
    ...(await presentCollectionBase(undefined, collection, {
      includeData: false,
      includeText: true,
    })),
    isPersonal: collection.isPersonal,
  };
}

/**
 * Registers collection-related MCP tools on the given server, filtered by
 * the OAuth scopes granted to the current token.
 *
 * @param server - the MCP server instance to register on.
 * @param scopes - the OAuth scopes granted to the access token.
 */
export function collectionTools(server: McpServer, scopes: string[]) {
  if (AuthenticationHelper.canAccess("collections.list", scopes)) {
    server.registerTool(
      "list_collections",
      {
        title: "List collections",
        description:
          "Lists all collections the authenticated user has access to. Returns a summary of each collection.",
        annotations: {
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
          readOnlyHint: true,
        },
        inputSchema: z.object({
          query: optionalString().describe(
            "An optional search query to filter collections by name."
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
              "The maximum number of results to return. Defaults to 25, max 100."
            ),
        }),
      },
      withTracing(
        "list_collections",
        async ({ query, offset, limit }, extra) => {
          try {
            const user = getActorFromContext(extra);
            const and: WhereOptions<Collection>[] = [
              { deletedAt: { [Op.eq]: null } },
              { archivedAt: { [Op.eq]: null } },
            ];

            if (query) {
              and.push(
                buildWhere<Collection>({
                  field: "name",
                  operator: "contains",
                  value: query,
                })
              );
            }

            const where: WhereOptions<Collection> = {
              [Op.and]: and,
            };

            const [collections, exactMatchCandidate] = await Promise.all([
              Collection.findAllWithCtx(buildAPIContext(extra), {
                where,
                order: [
                  Sequelize.literal('"collection"."index" collate "C"'),
                  ["updatedAt", "DESC"],
                ],
                offset: offset ?? 0,
                limit: limit ?? 25,
              }),

              // If the query looks like a collection ID or urlId, try direct
              // lookup so exact matches appear at the top of results.
              query && UrlHelper.SLUG_URL_REGEX.test(query)
                ? Collection.findByPk(query, { userId: user.id })
                : null,
            ]);
            const exactMatch =
              exactMatchCandidate &&
              can(user, "readDocument", exactMatchCandidate)
                ? exactMatchCandidate
                : null;

            const matchedCollections = [
              ...(exactMatch ? [exactMatch] : []),
              ...collections.filter((c) => c.id !== exactMatch?.id),
            ];
            const [shareUrls, presented] = await Promise.all([
              getPublicShareUrlsForCollections(
                user.team,
                matchedCollections.map((c) => c.id)
              ),
              Promise.all(
                matchedCollections.map(async (collection) => ({
                  collection,
                  presented: pathToUrl(
                    user.team,
                    await presentCollection(collection)
                  ),
                }))
              ),
            ]);

            const results = presented.map(({ collection, presented }) => {
              const shareUrl = shareUrls.get(collection.id);
              return {
                ...presented,
                ...(shareUrl !== undefined && { shareUrl }),
              };
            });

            return success(results);
          } catch (message) {
            return error(message);
          }
        }
      )
    );
  }

  if (AuthenticationHelper.canAccess("collections.create", scopes)) {
    server.registerTool(
      "create_collection",
      {
        title: "Create collection",
        description:
          "Creates a new collection. Collections are used to organize documents.",
        annotations: {
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          name: z.string().describe("The name of the collection."),
          description: z
            .string()
            .optional()
            .describe("A markdown description for the collection."),
          icon: optionalString().describe(
            "An icon for the collection. May be an emoji or a named icon; read the outline://icons resource for the list of available icon names."
          ),
          color: optionalString().describe(
            "The hex color for the collection icon, e.g. #FF0000."
          ),
          ownerIds: z
            .array(z.uuid())
            .max(CollectionValidation.maxOwners)
            .optional()
            .describe(
              "The IDs of users responsible for the collection, they also own every document in it. Owners must be members or admins of the workspace, use list_users to find user IDs."
            ),
        }),
      },
      withTracing("create_collection", async (input, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.auth;
          const team = await Team.findByPk(user.teamId, {
            rejectOnEmpty: true,
          });
          authorize(user, "createCollection", team);

          const collection = await sequelize.transaction(
            async (transaction) => {
              ctx.transaction = transaction;

              const created = Collection.build({
                name: input.name,
                description: input.description,
                icon: input.icon,
                color: input.color,
                teamId: user.teamId,
                createdById: user.id,
                permission: null,
              });
              await created.saveWithCtx(ctx);

              if (input.ownerIds?.length) {
                const reloaded = await Collection.findByPk(created.id, {
                  userId: user.id,
                  transaction,
                  rejectOnEmpty: true,
                });
                authorize(user, "manageOwners", reloaded);
                await reloaded.setOwnerIds(ctx, input.ownerIds);
                await reloaded.saveWithCtx(ctx);
                await reloaded.grantOwnerAccess(ctx, reloaded.ownerIds);
              }

              return created;
            }
          );

          return success({
            success: true,
            ...pathToUrl(user.team, {
              id: collection.id,
              name: collection.name,
              url: collection.path,
            }),
          });
        } catch (message) {
          return error(message);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("collections.update", scopes)) {
    server.registerTool(
      "update_collection",
      {
        title: "Update collection",
        description:
          "Updates an existing collection by its ID. Only the fields provided will be updated.",
        annotations: {
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z
            .string()
            .describe("The unique identifier of the collection to update."),
          name: optionalString().describe("The new name for the collection."),
          description: z
            .string()
            .optional()
            .describe("The new markdown description for the collection."),
          icon: z
            .string()
            .nullable()
            .optional()
            .describe(
              "An icon for the collection. Set to null to remove. May be an emoji or a named icon; read the outline://icons resource for the list of available icon names."
            ),
          color: z
            .string()
            .nullable()
            .optional()
            .describe(
              "The hex color for the collection icon. Set to null to remove."
            ),
          ownerIds: z
            .array(z.uuid())
            .max(CollectionValidation.maxOwners)
            .optional()
            .describe(
              "The complete list of IDs of users responsible for the collection, replacing any existing owners. Pass an empty array to remove all owners. Owners must be members or admins of the workspace, use list_users to find user IDs."
            ),
          properties: propertiesInput,
        }),
      },
      withTracing("update_collection", async (input, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.auth;

          return await sequelize.transaction(async (transaction) => {
            ctx.transaction = transaction;

            const collection = await Collection.findByPk(input.id, {
              userId: user.id,
              rejectOnEmpty: true,
              transaction,
            });
            authorize(user, "update", collection);
            if (input.ownerIds) {
              authorize(user, "manageOwners", collection);
            }

            const previousOwnerIds = collection.ownerIds ?? [];
            if (input.ownerIds) {
              await collection.setOwnerIds(ctx, input.ownerIds);
            }

            if (input.name !== undefined) {
              collection.name = input.name.trim();
            }
            if (input.description !== undefined) {
              collection.description = input.description;
            }
            if (input.icon !== undefined) {
              collection.icon = input.icon;
            }
            if (input.color !== undefined) {
              collection.color = input.color;
            }
            if (input.properties !== undefined) {
              collection.propertyDefinitions =
                await collectionPropertiesUpdater(ctx, {
                  collection,
                  definitions: toPropertyDefinitions(input.properties),
                });
            }

            // A write that changes nothing must fail loud rather than return a
            // success the caller would read as a completed write — the request
            // either carried no recognized fields or values identical to the
            // current collection.
            if (!collection.changed()) {
              return error(
                "The update resulted in no changes to the collection. Ensure at least one field is provided and differs from the current collection."
              );
            }

            await collection.saveWithCtx(ctx);

            await collection.grantOwnerAccess(
              ctx,
              difference(collection.ownerIds ?? [], previousOwnerIds)
            );

            return success({
              success: true,
              ...pathToUrl(user.team, {
                id: collection.id,
                name: collection.name,
                url: collection.path,
              }),
              ...(input.properties !== undefined && {
                propertyDefinitions: collection.propertyDefinitions ?? [],
              }),
            });
          });
        } catch (message) {
          return error(message);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("collections.delete", scopes)) {
    server.registerTool(
      "delete_collection",
      {
        title: "Delete collection",
        description:
          "Deletes a collection by its ID. Published documents within the collection, including archived ones, will be moved to the trash. Set archive to true to archive the collection instead of deleting it.",
        annotations: {
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z
            .string()
            .describe("The unique identifier of the collection to delete."),
          archive: z
            .boolean()
            .optional()
            .describe(
              "Set to true to archive the collection instead of deleting it. All documents within the collection will also be archived."
            ),
          reason: z
            .string()
            .trim()
            .max(DeprecationValidation.maxReasonLength)
            .nullish()
            .describe(
              "A plain text reason for archiving or deleting the collection. Omit to keep the existing reason, or use null or an empty string to clear it."
            ),
        }),
      },
      withTracing(
        "delete_collection",
        async ({ id, archive, reason }, context) => {
          try {
            if (archive) {
              authorizeScope("collections.archive", scopes);
            }

            const ctx = buildAPIContext(context);
            const { user } = ctx.auth;

            await sequelize.transaction(async (transaction) => {
              ctx.transaction = transaction;
              ctx.transaction = transaction;

              const collection = await Collection.findByPk(id, {
                userId: user.id,
                rejectOnEmpty: true,
                transaction,
              });

              authorize(user, archive ? "archive" : "delete", collection);

              if (reason !== undefined) {
                collection.deprecatedReason = reason || null;
              }

              if (archive) {
                await collection.archiveWithCtx(ctx);
              } else {
                await collection.destroyWithCtx(ctx);
              }
            });

            return success({ success: true });
          } catch (message) {
            return error(message);
          }
        }
      )
    );
  }
}
