import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collectDescendantIds } from "./notes.service";

describe("collectDescendantIds", () => {
  it("returns children of a shallow tree", async () => {
    const children = await collectDescendantIds("root", async (id) => {
      if (id === "root") return ["a", "b"];
      return [];
    });
    assert.deepEqual(children.sort(), ["a", "b"]);
  });

  it("traverses multiple levels", async () => {
    const tree: Record<string, string[]> = {
      root: ["a"],
      a: ["b", "c"],
      b: ["d"],
      c: [],
      d: [],
    };
    const children = await collectDescendantIds("root", async (id) => tree[id] ?? []);
    assert.deepEqual(children.sort(), ["a", "b", "c", "d"]);
  });

  it("handles cycles without infinite loops", async () => {
    const tree: Record<string, string[]> = {
      root: ["a"],
      a: ["b"],
      b: ["a"], // cycle
    };
    const children = await collectDescendantIds("root", async (id) => tree[id] ?? []);
    assert.deepEqual(children.sort(), ["a", "b"]);
  });

  it("returns empty for a leaf", async () => {
    const children = await collectDescendantIds("leaf", async () => []);
    assert.deepEqual(children, []);
  });

  it("excludes the root id from the result", async () => {
    const children = await collectDescendantIds("root", async (id) => {
      if (id === "root") return ["a", "b"];
      return [];
    });
    assert.equal(children.includes("root"), false);
  });
});