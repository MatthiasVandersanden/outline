import { Op, QueryTypes } from "sequelize";
import type { WhereOptions } from "sequelize";
import { PropertyType } from "@shared/types";
import { errToString } from "@shared/utils/error";
import Logger from "@server/logging/Logger";
import { Collection, Comment, Document, User } from "@server/models";
import type { Chunk, ChunkSource } from "@server/models/helpers/ChunkHelper";
import { ChunkHelper } from "@server/models/helpers/ChunkHelper";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { sequelize, sequelizeReadOnly } from "@server/storage/database";
import PostgresSearchProvider from "plugins/search-postgres/server/PostgresSearchProvider";
import { EmbeddingClient } from "./EmbeddingClient";

/** A passage that matches a semantic search. */
export interface Passage {
  /** The id of the chunk. */
  id: string;
  /** The id of the document the passage belongs to. */
  documentId: string;
  /** Where the text comes from. */
  source: ChunkSource;
  /** The id of the comment, for a comment passage. */
  sourceId: string | null;
  /** The path of headings above the passage, or a label for other sources. */
  heading: string | null;
  /** The anchor of the nearest heading above the passage, if any. */
  anchor: string | null;
  /** The plain text of the passage. */
  text: string;
  /** The fused rank score, higher is better. */
  score: number;
}

/** Options for a semantic search. */
export interface SemanticSearchOptions {
  /** The question or text to search for. */
  query: string;
  /** Limit the search to the documents of a collection. */
  collectionId?: string;
  /** Whether to include archived documents. */
  includeArchived?: boolean;
  /** The maximum number of passages to return. */
  limit?: number;
  /** The maximum number of passages to return from one document. */
  maxPerDocument?: number;
}

interface ChunkRow {
  id: string;
  documentId: string;
  source: ChunkSource;
  sourceId: string | null;
  heading: string | null;
  anchor: string | null;
  text: string;
  score: number | string;
}

/**
 * The passage index for semantic search. Documents, their comments and their
 * property values are split into chunks, embedded with a local model and
 * stored with a full-text vector, so that a search can combine meaning and
 * keywords.
 */
export class SemanticIndex {
  /** The number of candidates that each ranking contributes to a search. */
  public static readonly candidates = 50;

  /** The constant of reciprocal rank fusion, which damps the top ranks. */
  public static readonly rankConstant = 60;

  /**
   * Whether semantic search is configured and the database has its tables.
   * A missing table is logged once, and checked again after some time.
   *
   * @returns true if documents can be indexed and searched.
   */
  public static async isAvailable(): Promise<boolean> {
    if (!EmbeddingClient.isConfigured) {
      return false;
    }

    const now = Date.now();
    if (
      SemanticIndex.availability &&
      (SemanticIndex.availability.available ||
        now - SemanticIndex.availability.checkedAt < 10 * 60 * 1000)
    ) {
      return SemanticIndex.availability.available;
    }

    const [row] = await sequelize.query<{
      chunks: string | null;
      version: string | null;
    }>(
      `SELECT to_regclass('document_chunks')::text AS chunks,
        (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS version`,
      { type: QueryTypes.SELECT }
    );
    const available = !!row?.chunks;
    const [major = 0, minor = 0] = (row?.version ?? "0.0")
      .split(".")
      .map((part) => parseInt(part, 10) || 0);

    if (!available && !SemanticIndex.availability) {
      Logger.warn(
        "EMBEDDINGS_URL is set, but the document_chunks table does not exist. Use a database image with pgvector and run the create-document-chunks migration."
      );
    }

    SemanticIndex.availability = {
      available,
      checkedAt: now,
      iterativeScan: major > 0 || minor >= 8,
    };
    return available;
  }

  /**
   * Indexes a document again: its content, comments and property values.
   * Only chunks whose text changed are embedded again.
   *
   * @param documentId the id of the document.
   */
  public static async indexDocument(documentId: string): Promise<void> {
    const startedAt = new Date();
    const document = await Document.unscoped().findByPk(documentId, {
      paranoid: false,
    });

    if (!document) {
      return;
    }

    if (document.deletedAt || document.template) {
      await SemanticIndex.removeDocument(document.id);
      return;
    }

    const chunks = await SemanticIndex.chunksFor(document);
    const model = EmbeddingClient.model;
    const items = chunks.map((chunk) => {
      const input = ChunkHelper.embeddingInput(document.title, chunk);
      return { chunk, input, hash: ChunkHelper.hash(model, input) };
    });

    // Embeddings of unchanged chunks are reused.
    const existing = await sequelize.query<{
      contentHash: string;
      embedding: string;
    }>(
      `SELECT DISTINCT ON ("contentHash") "contentHash", "embedding"::text AS "embedding"
       FROM document_chunks WHERE "documentId" = :documentId`,
      { replacements: { documentId: document.id }, type: QueryTypes.SELECT }
    );
    const embeddings = new Map(
      existing.map((row) => [row.contentHash, row.embedding])
    );

    const missing = [
      ...new Map(
        items
          .filter((item) => !embeddings.has(item.hash))
          .map((item) => [item.hash, item.input])
      ),
    ];
    if (missing.length) {
      const vectors = await EmbeddingClient.embed(
        missing.map(([, input]) => input)
      );
      missing.forEach(([hash], index) => {
        embeddings.set(hash, EmbeddingClient.toVectorLiteral(vectors[index]));
      });
    }

    await sequelize.transaction(async (transaction) => {
      await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext(:key))`, {
        replacements: { key: `document_chunks:${document.id}` },
        transaction,
      });
      await sequelize.query(
        `DELETE FROM document_chunks WHERE "documentId" = :documentId`,
        { replacements: { documentId: document.id }, transaction }
      );

      for (const [position, item] of items.entries()) {
        await sequelize.query(
          `INSERT INTO document_chunks
            ("documentId", "teamId", "source", "sourceId", "position", "heading", "anchor", "text", "contentHash", "embedding")
           VALUES
            (:documentId, :teamId, :source, :sourceId, :position, :heading, :anchor, :text, :contentHash, CAST(:embedding AS halfvec))`,
          {
            replacements: {
              documentId: document.id,
              teamId: document.teamId,
              source: item.chunk.source,
              sourceId: item.chunk.sourceId,
              position,
              heading: item.chunk.heading,
              anchor: item.chunk.anchor,
              text: item.chunk.text,
              contentHash: item.hash,
              embedding: embeddings.get(item.hash) ?? null,
            },
            transaction,
          }
        );
      }

      await sequelize.query(
        `INSERT INTO document_embedding_states ("documentId", "teamId", "model", "indexedAt")
         VALUES (:documentId, :teamId, :model, :indexedAt)
         ON CONFLICT ("documentId") DO UPDATE
           SET "model" = EXCLUDED."model", "indexedAt" = EXCLUDED."indexedAt"`,
        {
          replacements: {
            documentId: document.id,
            teamId: document.teamId,
            model,
            indexedAt: startedAt,
          },
          transaction,
        }
      );
    });
  }

  /**
   * Removes a document from the index.
   *
   * @param documentId the id of the document.
   */
  public static async removeDocument(documentId: string): Promise<void> {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `DELETE FROM document_chunks WHERE "documentId" = :documentId`,
        { replacements: { documentId }, transaction }
      );
      await sequelize.query(
        `DELETE FROM document_embedding_states WHERE "documentId" = :documentId`,
        { replacements: { documentId }, transaction }
      );
    });
  }

  /**
   * Returns documents whose index is missing or out of date: never indexed,
   * indexed with another model, or changed since, including their comments.
   *
   * @param limit the maximum number of ids to return.
   * @returns the document ids, most recently updated first.
   */
  public static async findStaleDocumentIds(limit: number): Promise<string[]> {
    const rows = await sequelizeReadOnly.query<{ id: string }>(
      `SELECT d."id" FROM documents d
       LEFT JOIN document_embedding_states s ON s."documentId" = d."id"
       WHERE d."deletedAt" IS NULL
         AND d."template" = false
         AND (
           s."documentId" IS NULL
           OR s."model" <> :model
           OR d."updatedAt" > s."indexedAt"
           OR EXISTS (
             SELECT 1 FROM comments c
             WHERE c."documentId" = d."id"
               AND (c."updatedAt" > s."indexedAt" OR c."deletedAt" > s."indexedAt")
           )
         )
       ORDER BY d."updatedAt" DESC
       LIMIT :limit`,
      {
        replacements: { model: EmbeddingClient.model, limit },
        type: QueryTypes.SELECT,
      }
    );
    return rows.map((row) => row.id);
  }

  /**
   * Searches the passages of the documents that the user can read. The
   * nearest chunks by meaning and the best chunks by keywords are fused with
   * reciprocal rank fusion.
   *
   * @param user the user searching.
   * @param options the search options.
   * @returns the passages, best first.
   */
  public static async search(
    user: User,
    options: SemanticSearchOptions
  ): Promise<Passage[]> {
    const { limit = 10, maxPerDocument = 3 } = options;
    const query = options.query.slice(0, PostgresSearchProvider.maxQueryLength);

    const where: WhereOptions<Document> = {
      [Op.and]: [
        await Document.accessibleWhere(user),
        {
          deletedAt: { [Op.eq]: null },
          template: false,
          sourceMetadata: { trial: { [Op.is]: null } },
        },
        ...(options.includeArchived ? [] : [{ archivedAt: { [Op.eq]: null } }]),
        ...(options.collectionId
          ? [{ collectionId: options.collectionId }]
          : []),
      ],
    };
    const documents = await Document.unsafeFindAll({
      scope: null,
      attributes: ["id"],
      where,
    });
    const documentIds = documents.map((document) => document.id);

    if (!documentIds.length) {
      return [];
    }

    const [embedding] = await EmbeddingClient.embed([query]);
    const bind = {
      embedding: EmbeddingClient.toVectorLiteral(embedding),
      documentIds,
      query: PostgresSearchProvider.webSearchQuery(query),
      candidates: SemanticIndex.candidates,
      rankConstant: SemanticIndex.rankConstant,
      limit: limit * maxPerDocument,
    };

    let rows: ChunkRow[];
    try {
      rows = await SemanticIndex.runSearch(bind, true);
    } catch (err) {
      // A query that is not valid tsquery syntax is searched by meaning only.
      if (!errToString(err).includes("tsquery")) {
        throw err;
      }
      rows = await SemanticIndex.runSearch(bind, false);
    }

    const perDocument = new Map<string, number>();
    const passages: Passage[] = [];

    for (const row of rows) {
      const count = perDocument.get(row.documentId) ?? 0;
      if (count >= maxPerDocument) {
        continue;
      }
      perDocument.set(row.documentId, count + 1);
      passages.push({ ...row, score: Number(row.score) });
      if (passages.length >= limit) {
        break;
      }
    }

    return passages;
  }

  private static availability:
    | { available: boolean; checkedAt: number; iterativeScan: boolean }
    | undefined;

  private static runSearch(
    bind: Record<string, unknown>,
    includeText: boolean
  ): Promise<ChunkRow[]> {
    const keywordRanking = includeText
      ? `, text_ranked AS (
          SELECT "id", row_number() OVER (ORDER BY "rank" DESC) AS "rank"
          FROM (
            SELECT c."id", ts_rank_cd(c."searchVector", q."query") AS "rank"
            FROM document_chunks c,
              (SELECT ${PostgresSearchProvider.tsQuery("$query")} AS "query") q
            WHERE c."documentId" = ANY($documentIds::uuid[])
              AND c."searchVector" @@ q."query"
            ORDER BY "rank" DESC
            LIMIT $candidates
          ) t
        )`
      : `, text_ranked AS (SELECT NULL::uuid AS "id", NULL::bigint AS "rank" WHERE false)`;

    return sequelizeReadOnly.transaction(async (transaction) => {
      // Keep filtering by document while walking the vector index, so that a
      // user with access to few documents still gets enough candidates.
      if (SemanticIndex.availability?.iterativeScan) {
        await sequelizeReadOnly.query(
          `SET LOCAL hnsw.iterative_scan = relaxed_order`,
          { transaction }
        );
      }
      await sequelizeReadOnly.query(`SET LOCAL hnsw.ef_search = 100`, {
        transaction,
      });

      return sequelizeReadOnly.query<ChunkRow>(
        `WITH vector_ranked AS (
          SELECT "id", row_number() OVER (ORDER BY "distance") AS "rank"
          FROM (
            SELECT "id", "embedding" <=> $embedding::halfvec AS "distance"
            FROM document_chunks
            WHERE "documentId" = ANY($documentIds::uuid[])
            ORDER BY "distance"
            LIMIT $candidates
          ) v
        )${keywordRanking}
        SELECT c."id", c."documentId", c."source", c."sourceId", c."heading", c."anchor", c."text",
          COALESCE(1.0 / ($rankConstant + vr."rank"), 0) +
          COALESCE(1.0 / ($rankConstant + tr."rank"), 0) AS "score"
        FROM (SELECT "id" FROM vector_ranked UNION SELECT "id" FROM text_ranked) ids
        JOIN document_chunks c ON c."id" = ids."id"
        LEFT JOIN vector_ranked vr ON vr."id" = c."id"
        LEFT JOIN text_ranked tr ON tr."id" = c."id"
        ORDER BY "score" DESC, c."position" ASC
        LIMIT $limit`,
        { bind, type: QueryTypes.SELECT, transaction }
      );
    });
  }

  private static async chunksFor(document: Document): Promise<Chunk[]> {
    const chunks = ChunkHelper.fromDocument(
      DocumentHelper.toProsemirror(document)
    );

    const comments = await Comment.findAll({
      where: { documentId: document.id },
      order: [["createdAt", "ASC"]],
    });
    chunks.push(
      ...ChunkHelper.fromComments(
        comments.flatMap((comment) => {
          try {
            return [
              {
                id: comment.id,
                text: DocumentHelper.toPlainText(comment.data),
                authorName: comment.createdBy?.name,
              },
            ];
          } catch (err) {
            Logger.warn("Could not read comment for semantic index", {
              commentId: comment.id,
              error: errToString(err),
            });
            return [];
          }
        })
      )
    );

    if (document.collectionId && document.properties) {
      const collection = await Collection.unscoped().findByPk(
        document.collectionId,
        { attributes: ["id", "propertyDefinitions"], paranoid: false }
      );
      const definitions = collection?.propertyDefinitions ?? [];
      const values = document.properties;
      const userIds = definitions
        .filter((definition) => definition.type === PropertyType.User)
        .flatMap((definition) => {
          const value = values[definition.id];
          return Array.isArray(value)
            ? value
            : typeof value === "string"
              ? [value]
              : [];
        });
      const users = userIds.length
        ? await User.unscoped().findAll({
            attributes: ["id", "name"],
            where: { id: userIds, teamId: document.teamId },
            paranoid: false,
          })
        : [];

      chunks.push(
        ...ChunkHelper.fromProperties(
          definitions,
          values,
          new Map(users.map((user) => [user.id, user.name]))
        )
      );
    }

    return chunks;
  }
}
