import { HNSW_INDEX_NAME, hnswIndexSql } from "./vector-index";
import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, type Sequelize } from "sequelize";

/** pgvector accepts a literal like '[0.1,0.2,…]' cast with ::vector. */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

/**
 * Raw-SQL access to `chunk_embeddings`: Sequelize has no
 * vector type, so rows are written with `:embedding::vector` and read with
 * `embedding::text`.
 */
@Injectable()
export class ChunkEmbeddingsRepository {
  private readonly logger = new Logger(ChunkEmbeddingsRepository.name);
  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  async upsertMany(model: string, rows: { chunkId: string; embedding: number[] }[]): Promise<void> {
    for (const row of rows) {
      if (!row.embedding.length) continue;
      await this.sequelize.query(
        `INSERT INTO chunk_embeddings (chunk_id, model, dimensions, embedding, created_at, updated_at)
         VALUES (:chunkId, :model, :dimensions, :embedding::vector, NOW(), NOW())
         ON CONFLICT (chunk_id, model) DO UPDATE SET
           embedding = EXCLUDED.embedding, dimensions = EXCLUDED.dimensions, updated_at = NOW()`,
        {
          type: QueryTypes.UPSERT,
          replacements: {
            chunkId: row.chunkId,
            model,
            dimensions: row.embedding.length,
            embedding: toVectorLiteral(row.embedding),
          },
        },
      );
    }
  }

  /** Chunks of one note without an embedding for `model`. */
  async missingForNote(noteId: string, model: string): Promise<{ id: string; text: string }[]> {
    return (await this.sequelize.query(
      `SELECT c.id, c.text FROM chunks c
       LEFT JOIN chunk_embeddings e ON e.chunk_id = c.id AND e.model = :model
       WHERE c.note_id = :noteId AND e.chunk_id IS NULL
       ORDER BY c.ord`,
      { type: QueryTypes.SELECT, replacements: { noteId, model } },
    )) as { id: string; text: string }[];
  }

  /** Note ids that have at least one chunk lacking an embedding for `model` (boot backfill). */
  async notesMissing(model: string): Promise<string[]> {
    const rows = (await this.sequelize.query(
      `SELECT DISTINCT c.note_id FROM chunks c
       LEFT JOIN chunk_embeddings e ON e.chunk_id = c.id AND e.model = :model
       WHERE e.chunk_id IS NULL`,
      { type: QueryTypes.SELECT, replacements: { model } },
    )) as { note_id: string }[];
    return rows.map((r) => r.note_id);
  }

  /**
   * Make `chunk_embeddings.embedding` a `vector(dims)` column. pgvector needs a fixed
   * dimension to index the column, so a model with a different vector size means
   * retyping it: drop the HNSW index, discard rows of any other size (they belong to
   * a model that can no longer be queried against this column anyway), alter the
   * type, and rebuild the index. Rows of the same size (other models) survive.
   * Returns true when the column was changed.
   */
  async ensureDimensions(dims: number): Promise<boolean> {
    const current = await this.columnDimensions();
    if (current === dims) return false;
    await this.sequelize.transaction(async (transaction) => {
      await this.sequelize.query(`DROP INDEX IF EXISTS ${HNSW_INDEX_NAME}`, { transaction });
      await this.sequelize.query(`DELETE FROM chunk_embeddings WHERE dimensions <> :dims`, {
        replacements: { dims },
        transaction,
      });
      await this.sequelize.query(`ALTER TABLE chunk_embeddings ALTER COLUMN embedding TYPE vector(${Number(dims)})`, {
        transaction,
      });
      // Above 2000 dims this is a halfvec expression index; above 4000 pgvector has no
      // HNSW at all and search runs a sequential scan (see vector-index.ts).
      const index = hnswIndexSql(dims);
      if (index) {
        await this.sequelize.query(index, { transaction });
      } else {
        this.logger.warn(
          `No HNSW index for vector(${dims}): pgvector indexes at most 4000 dimensions; search will scan`,
        );
      }
    });
    return true;
  }

  /** Declared dimension of the `embedding` column (from the migration), or null if untyped. */
  async columnDimensions(): Promise<number | null> {
    const rows = (await this.sequelize.query(
      `SELECT a.atttypmod AS dims FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relname = 'chunk_embeddings' AND a.attname = 'embedding' AND a.attnum > 0`,
      { type: QueryTypes.SELECT },
    )) as { dims: number }[];
    const dims = Number(rows[0]?.dims);
    return dims > 0 ? dims : null;
  }
}
