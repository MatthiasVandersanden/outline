"use strict";

/**
 * Adds a second, language neutral text search configuration to the document
 * search index. "outline_simple" keeps every word without stemming and folds
 * accents, so that words in any language and with or without accents match,
 * while the existing English configuration keeps stemming English words.
 */
const searchFunction = (configs) => `
CREATE OR REPLACE FUNCTION documents_search_trigger() RETURNS trigger AS $$
declare
  "textLength" integer := 1000000;
begin
  loop
    begin
      new."searchVector" := ${configs
        .map(
          (config) => `
        setweight(to_tsvector('${config}', coalesce(new.title, '')),'A') ||
        setweight(to_tsvector('${config}', coalesce(array_to_string(new."previousTitles", ' , '),'')),'C') ||
        setweight(to_tsvector('${config}', substring(coalesce(new.text, ''), 1, "textLength")), 'D')`
        )
        .join(" ||")};
      return new;
    exception when program_limit_exceeded then
      if "textLength" = 0 then
        raise;
      end if;

      -- The tsvector limit is on the output size, so index a shorter prefix.
      "textLength" := "textLength" / 2;
    end;
  end loop;
end
$$ LANGUAGE plpgsql;
`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `CREATE EXTENSION IF NOT EXISTS unaccent;`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'outline_simple') THEN
            CREATE TEXT SEARCH CONFIGURATION outline_simple (COPY = simple);
            ALTER TEXT SEARCH CONFIGURATION outline_simple
              ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;
          END IF;
        END
        $$;
        `,
        { transaction }
      );
      await queryInterface.sequelize.query(
        searchFunction(["english", "outline_simple"]),
        { transaction }
      );

      // The trigger runs on updates of these columns, which rebuilds the index
      // of every existing document with the new configuration.
      await queryInterface.sequelize.query(
        `UPDATE documents SET title = title;`,
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(searchFunction(["english"]), {
        transaction,
      });
      await queryInterface.sequelize.query(
        `UPDATE documents SET title = title;`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `DROP TEXT SEARCH CONFIGURATION IF EXISTS outline_simple;`,
        { transaction }
      );
    });
  },
};
