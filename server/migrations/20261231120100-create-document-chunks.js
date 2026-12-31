"use strict";

/**
 * Creates the passage index used by semantic search: the documents, their
 * comments and their property values split into chunks, each with an
 * embedding from a local model (bge-m3, 1024 dimensions) and a full-text
 * vector.
 *
 * The tables need the pgvector extension. When the database server does not
 * have it, as with the plain postgres image, the migration changes nothing and
 * semantic search stays unavailable. To create the tables later, switch to an
 * image with pgvector, such as pgvector/pgvector:pg17, then run
 *
 *   DELETE FROM "SequelizeMeta" WHERE name = '20261231120100-create-document-chunks.js';
 *
 * and restart the wiki, which runs the migration again.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(
      `SELECT 1 FROM pg_available_extensions WHERE name = 'vector';`
    );
    if (!rows.length) {
      // oxlint-disable-next-line no-console
      console.warn(
        "pgvector is not available on this database server, semantic search is disabled. See server/migrations/20261231120100-create-document-chunks.js."
      );
      return;
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `CREATE EXTENSION IF NOT EXISTS vector;`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS document_chunks (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "documentId" uuid NOT NULL REFERENCES documents("id") ON DELETE CASCADE,
          "teamId" uuid NOT NULL REFERENCES teams("id") ON DELETE CASCADE,
          "source" varchar(32) NOT NULL,
          "sourceId" uuid,
          "position" integer NOT NULL,
          "heading" text,
          "anchor" text,
          "text" text NOT NULL,
          "contentHash" varchar(64) NOT NULL,
          "embedding" halfvec(1024) NOT NULL,
          "searchVector" tsvector GENERATED ALWAYS AS (
            to_tsvector('english', coalesce("heading", '') || ' ' || "text") ||
            to_tsvector('outline_simple', coalesce("heading", '') || ' ' || "text")
          ) STORED,
          "createdAt" timestamp with time zone NOT NULL DEFAULT now()
        );
        `,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `CREATE INDEX IF NOT EXISTS document_chunks_document_id ON document_chunks ("documentId");`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `CREATE INDEX IF NOT EXISTS document_chunks_search_vector ON document_chunks USING gin ("searchVector");`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `CREATE INDEX IF NOT EXISTS document_chunks_embedding ON document_chunks USING hnsw ("embedding" halfvec_cosine_ops);`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS document_embedding_states (
          "documentId" uuid PRIMARY KEY REFERENCES documents("id") ON DELETE CASCADE,
          "teamId" uuid NOT NULL REFERENCES teams("id") ON DELETE CASCADE,
          "model" varchar(255) NOT NULL,
          "indexedAt" timestamp with time zone NOT NULL
        );
        `,
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DROP TABLE IF EXISTS document_embedding_states;`
    );
    await queryInterface.sequelize.query(
      `DROP TABLE IF EXISTS document_chunks;`
    );
  },
};
