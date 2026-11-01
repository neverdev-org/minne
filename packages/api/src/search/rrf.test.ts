import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { capPerGroup, rrfMerge } from "./rrf";

describe("rrfMerge", () => {
  it("ranks a key found in both lists above single-list keys", () => {
    const merged = rrfMerge([
      ["a", "b", "c"],
      ["c", "d"],
    ]);
    assert.equal(merged[0].key, "c");
    assert.ok(merged[0].score > merged[1].score);
    assert.deepEqual(
      merged.map((m) => m.key),
      ["c", "a", "b", "d"]
    );
  });
  it("uses 1/(k+rank) with k=60", () => {
    const [top] = rrfMerge([["x"]]);
    assert.ok(Math.abs(top.score - 1 / 61) < 1e-12);
  });
  it("handles empty input", () => {
    assert.deepEqual(rrfMerge([[], []]), []);
  });
});

describe("capPerGroup", () => {
  it("keeps at most two per note in order", () => {
    const hits = [
      { note: "n1", id: 1 },
      { note: "n1", id: 2 },
      { note: "n2", id: 3 },
      { note: "n1", id: 4 },
      { note: "n2", id: 5 },
    ];
    assert.deepEqual(
      capPerGroup(hits, (h) => h.note).map((h) => h.id),
      [1, 2, 3, 5]
    );
  });
});
