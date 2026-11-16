import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { type MoveError, planMove, type MovePlanInput } from "./move-plan";

const base = (over: Partial<MovePlanInput> = {}): MovePlanInput => ({
  note: { id: "root", title: "Ideas", spaceId: "A", parentId: null },
  targetSpaceId: "A",
  targetParent: null,
  descendantIds: ["child", "grandchild"],
  targetSiblings: [],
  roles: { source: "owner", target: "editor" },
  incomingLinksFromSource: 0,
  members: { source: ["u1"], target: ["u1"] },
  ...over,
});

describe("planMove", () => {
  it("moves the whole subtree across spaces, keeping the same ids", () => {
    const plan = planMove(base({ targetSpaceId: "B" }));
    assert.equal(plan.crossSpace, true);
    assert.deepEqual(plan.moved, ["root", "child", "grandchild"]);
  });

  it("within a space only the root changes; descendants keep their parents", () => {
    const plan = planMove(base({ targetParent: { id: "p", ancestorIds: ["p"] } }));
    assert.equal(plan.crossSpace, false);
    assert.deepEqual(plan.moved, ["root"]);
  });

  it("rejects a note as its own parent and moves into its own subtree", () => {
    assert.throws(
      () => planMove(base({ targetParent: { id: "root", ancestorIds: ["root"] } })),
      (e: MoveError) => e.code === "self_parent",
    );
    assert.throws(
      () => planMove(base({ targetParent: { id: "grandchild", ancestorIds: ["grandchild", "child", "root"] } })),
      (e: MoveError) => e.code === "cycle",
    );
    // Cross-space cannot smuggle a cycle either: the parent is a descendant.
    assert.throws(
      () => planMove(base({ targetSpaceId: "B", targetParent: { id: "child", ancestorIds: ["child"] } })),
      (e: MoveError) => e.code === "cycle",
    );
  });

  it("requires edit rights in the source and, across spaces, in the target", () => {
    assert.throws(
      () => planMove(base({ roles: { source: "viewer", target: "owner" } })),
      (e: MoveError) => e.code === "forbidden",
    );
    assert.throws(
      () => planMove(base({ targetSpaceId: "B", roles: { source: "editor", target: "viewer" } })),
      (e: MoveError) => e.code === "forbidden",
    );
    assert.throws(
      () => planMove(base({ targetSpaceId: "B", roles: { source: "editor", target: null } })),
      (e: MoveError) => e.code === "forbidden",
    );
    // A read-only target does not matter for a move within the source space.
    assert.doesNotThrow(() => planMove(base({ roles: { source: "editor", target: "viewer" } })));
  });

  it("reports a collision only for the root's title against its new siblings", () => {
    const plan = planMove(
      base({
        targetSpaceId: "B",
        targetSiblings: [
          { id: "s1", title: "ideas" },
          { id: "s2", title: "Other" },
          { id: "s3", title: "Grandchild title" },
        ],
      }),
    );
    assert.deepEqual(plan.collisions, [{ title: "ideas", siblingId: "s1" }]);
  });

  it("warns about incoming links only when the target space has different members", () => {
    const linked = { incomingLinksFromSource: 2, targetSpaceId: "B" };
    assert.deepEqual(
      planMove(base({ ...linked, members: { source: ["u1", "u2"], target: ["u2", "u1"] } })).warnings,
      [],
    );
    const plan = planMove(base({ ...linked, members: { source: ["u1"], target: ["u1", "u3"] } }));
    assert.equal(plan.warnings.length, 1);
    assert.match(plan.warnings[0], /2 notes in the source space link/);
    // No incoming links, no warning; same space, no warning.
    assert.deepEqual(planMove(base({ targetSpaceId: "B", members: { source: ["u1"], target: ["u9"] } })).warnings, []);
    assert.deepEqual(
      planMove(base({ incomingLinksFromSource: 5, members: { source: ["u1"], target: ["u9"] } })).warnings,
      [],
    );
  });
});
