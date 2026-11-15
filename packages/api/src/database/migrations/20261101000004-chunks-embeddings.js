"use strict";

/**
 * Search tables.
 *
 * `chunks.tsv` is a generated column (english config), so the FTS index is always
 * in sync with `text` without application code touching it.
 *
 * `chunk_embeddings.embedding` must have a fixed dimension for pgvector to index it,
 * so the column is created as `vector(EMBED_DIMENSIONS)` (default 1536, read from the
 * repo-root .env via src/database/config.js, which sequelize-cli loads first). Changing
 * EMBED_DIMENSIONS later means a new migration that alters the column type and rebuilds
 * the index; the API logs a warning at boot when the configured value differs.
 */
function embedDimensions() {
  const n = Number(process.env.EMBED_DIMENSIONS);
  return Number.isInteger(n) && n > 0 ? n : 1536;
}

/**
 * Mirrors src/embeddings/vector-index.ts: HNSW on `vector` stops at 2000 dimensions,
 * on `halfvec` at 4000 (then it is an expression index the search query matches);
 * above that there is no index.
 */
function hnswIndexSql(dims) {
  if (dims <= 2000)
    return "CREATE INDEX chunk_embeddings_hnsw_idx ON chunk_embeddings USING hnsw (embedding vector_cosine_ops);";
  if (dims <= 4000)
    return `CREATE INDEX chunk_embeddings_hnsw_idx ON chunk_embeddings USING hnsw ((embedding::halfvec(${dims})) halfvec_cosine_ops);`;
  return null;
}

module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "chunks",
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal("uuid_generate_v4()"), primaryKey: true },
          note_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "notes", key: "id" },
            onDelete: "CASCADE",
          },
          block_id: { type: Sequelize.STRING, allowNull: true },
          ord: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          text: { type: Sequelize.TEXT, allowNull: false },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE chunks ADD COLUMN tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED;`,
        { transaction },
      );
      await queryInterface.addIndex("chunks", ["note_id", "ord"], { transaction });
      await queryInterface.sequelize.query(`CREATE INDEX chunks_tsv_idx ON chunks USING GIN (tsv);`, { transaction });

      const dims = embedDimensions();
      await queryInterface.sequelize.query(
        `
        CREATE TABLE chunk_embeddings (
          chunk_id    uuid          NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
          model       varchar(128)  NOT NULL,
          dimensions  integer       NOT NULL,
          embedding   vector(${dims}) NOT NULL,
          created_at  timestamptz   NOT NULL DEFAULT now(),
          updated_at  timestamptz   NOT NULL DEFAULT now(),
          PRIMARY KEY (chunk_id, model)
        );
      `,
        { transaction },
      );
      // HNSW: no training step, good recall at any table size; cosine matches the query operator (<=>).
      const index = hnswIndexSql(dims);
      if (index) await queryInterface.sequelize.query(index, { transaction });
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query("DROP TABLE IF EXISTS chunk_embeddings;", { transaction });
      await queryInterface.dropTable("chunks", { transaction });
    }),
};
