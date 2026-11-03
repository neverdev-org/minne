/**
 * pgvector limits: an HNSW index on `vector` takes at most 2000 dimensions, on
 * `halfvec` (16-bit floats) at most 4000. Models such as Qwen3-Embedding-4B return
 * 2560, so above 2000 the index is an expression index over a halfvec cast, and the
 * query must order by the same expression to use it. Above 4000 there is no index
 * and search falls back to a sequential scan, which is fine for a personal store.
 *
 * The migration that creates the table (20261101000004) mirrors this logic in JS.
 */
export const HNSW_VECTOR_MAX_DIMS = 2000;
export const HNSW_HALFVEC_MAX_DIMS = 4000;

export const HNSW_INDEX_NAME = "chunk_embeddings_hnsw_idx";

/** CREATE INDEX statement for the given column size, or null when pgvector cannot index it. */
export function hnswIndexSql(dims: number): string | null {
  const n = Math.trunc(dims);
  if (!(n > 0)) return null;
  if (n <= HNSW_VECTOR_MAX_DIMS) {
    return `CREATE INDEX ${HNSW_INDEX_NAME} ON chunk_embeddings USING hnsw (embedding vector_cosine_ops)`;
  }
  if (n <= HNSW_HALFVEC_MAX_DIMS) {
    return `CREATE INDEX ${HNSW_INDEX_NAME} ON chunk_embeddings USING hnsw ((embedding::halfvec(${n})) halfvec_cosine_ops)`;
  }
  return null;
}

/** `ORDER BY` expression for cosine distance that matches the index for this size. */
export function cosineDistanceSql(column: string, param: string, dims: number): string {
  const n = Math.trunc(dims);
  if (n > HNSW_VECTOR_MAX_DIMS && n <= HNSW_HALFVEC_MAX_DIMS) {
    return `(${column}::halfvec(${n})) <=> (${param}::halfvec(${n}))`;
  }
  return `${column} <=> ${param}::vector`;
}
