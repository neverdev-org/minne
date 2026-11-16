import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cosineDistanceSql, hnswIndexSql } from "./vector-index";

describe("pgvector index strategy by dimension", () => {
  it("uses a plain vector HNSW index up to 2000 dims", () => {
    assert.match(hnswIndexSql(1536)!, /hnsw \(embedding vector_cosine_ops\)/);
    assert.match(hnswIndexSql(2000)!, /vector_cosine_ops/);
    assert.equal(cosineDistanceSql("e.embedding", ":vec", 1536), "e.embedding <=> :vec::vector");
  });
  it("switches to a halfvec expression index between 2001 and 4000 dims", () => {
    assert.match(hnswIndexSql(2560)!, /hnsw \(\(embedding::halfvec\(2560\)\) halfvec_cosine_ops\)/);
    assert.equal(
      cosineDistanceSql("e.embedding", ":vec", 2560),
      "(e.embedding::halfvec(2560)) <=> (:vec::halfvec(2560))",
    );
    assert.match(hnswIndexSql(4000)!, /halfvec/);
  });
  it("gives up on an index above 4000 dims but still orders correctly", () => {
    assert.equal(hnswIndexSql(4096), null);
    assert.equal(hnswIndexSql(0), null);
    assert.equal(cosineDistanceSql("e.embedding", ":vec", 4096), "e.embedding <=> :vec::vector");
  });
});
