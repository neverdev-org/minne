import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { resolvePlacement, type ParentRefDeps, type ParentRole } from "./parent-ref";

const NOTES_SPACE = { id: "s-notes", name: "Notes" };
const MINNE_SPACE = { id: "s-minne", name: "Minne" };
const SHARED_SPACE = { id: "s-shared", name: "Shared" };
const FOREIGN_SPACE = { id: "s-foreign", name: "Someone else's" };
const SPACES = [NOTES_SPACE, MINNE_SPACE, SHARED_SPACE, FOREIGN_SPACE];

const PARENT_IN_MINNE = "9cae396d-0000-4000-8000-000000000001";
const PARENT_IN_SHARED = "9cae396d-0000-4000-8000-000000000002";
const PARENT_FOREIGN = "9cae396d-0000-4000-8000-000000000003";
const MISSING = "9cae396d-0000-4000-8000-000000000009";

const NOTES = new Map([
  [PARENT_IN_MINNE, MINNE_SPACE.id],
  [PARENT_IN_SHARED, SHARED_SPACE.id],
  [PARENT_FOREIGN, FOREIGN_SPACE.id],
]);
const ROLES: Record<string, ParentRole> = {
  [NOTES_SPACE.id]: "owner",
  [MINNE_SPACE.id]: "owner",
  [SHARED_SPACE.id]: "viewer",
};
// Title paths, per space.
const PATHS: Record<string, Record<string, string>> = {
  [NOTES_SPACE.id]: { "projects/minne": "path-notes" },
  [MINNE_SPACE.id]: { "projects/minne": "path-minne" },
};

function deps(fallback = NOTES_SPACE): ParentRefDeps {
  return {
    noteById: async (id) => (NOTES.has(id) ? { id, spaceId: NOTES.get(id)! } : null),
    roleIn: async (spaceId) => ROLES[spaceId] ?? null,
    spaceById: async (spaceId) => SPACES.find((s) => s.id === spaceId) ?? null,
    resolveSpace: async (ref) => {
      if (!ref) return fallback;
      const s = SPACES.find((x) => ROLES[x.id] && (x.id === ref || x.name.toLowerCase() === ref.toLowerCase()));
      if (!s) throw new NotFoundException(`Space "${ref}" not found`);
      return s;
    },
    resolveTitlePath: async (spaceId, path) => {
      const id = PATHS[spaceId]?.[path.toLowerCase()];
      if (!id) throw new NotFoundException(`No note at "${path}" in this space`);
      return { id };
    },
  };
}

describe("resolvePlacement", () => {
  it("parent id in a non-default space, no space: uses the parent's space", async () => {
    const r = await resolvePlacement(deps(), { parent: PARENT_IN_MINNE });
    assert.deepEqual(r, { space: MINNE_SPACE, parentId: PARENT_IN_MINNE });
  });

  it("parent id with a matching space works", async () => {
    const r = await resolvePlacement(deps(), { space: "minne", parent: PARENT_IN_MINNE });
    assert.deepEqual(r, { space: MINNE_SPACE, parentId: PARENT_IN_MINNE });
  });

  it("parent id with a mismatching space fails and names both spaces", async () => {
    await assert.rejects(
      resolvePlacement(deps(), { space: "Notes", parent: PARENT_IN_MINNE }),
      (e: unknown) => e instanceof BadRequestException && /"Minne"/.test(e.message) && /"Notes"/.test(e.message),
    );
  });

  it("parent id in an inaccessible space reads as not found", async () => {
    await assert.rejects(resolvePlacement(deps(), { parent: PARENT_FOREIGN }), NotFoundException);
    await assert.rejects(resolvePlacement(deps(), { parent: MISSING }), NotFoundException);
    // Even with a space argument, the error must not reveal the note's space.
    await assert.rejects(
      resolvePlacement(deps(), { space: "Notes", parent: PARENT_FOREIGN }),
      (e: unknown) => e instanceof NotFoundException && !/Someone/.test(e.message),
    );
  });

  it("parent id in a read-only space is a permission error", async () => {
    await assert.rejects(resolvePlacement(deps(), { parent: PARENT_IN_SHARED }), ForbiddenException);
  });

  it("title path still resolves per space", async () => {
    assert.deepEqual(await resolvePlacement(deps(), { parent: "Projects/Minne" }), {
      space: NOTES_SPACE,
      parentId: "path-notes",
    });
    assert.deepEqual(await resolvePlacement(deps(), { space: "Minne", parent: "Projects/Minne" }), {
      space: MINNE_SPACE,
      parentId: "path-minne",
    });
    // Moves fall back to the note's own space.
    assert.deepEqual(await resolvePlacement(deps(MINNE_SPACE), { parent: "Projects/Minne" }), {
      space: MINNE_SPACE,
      parentId: "path-minne",
    });
  });

  it("no parent: the given space, else the fallback", async () => {
    assert.deepEqual(await resolvePlacement(deps(), {}), { space: NOTES_SPACE, parentId: null });
    assert.deepEqual(await resolvePlacement(deps(), { space: "Minne", parent: null }), {
      space: MINNE_SPACE,
      parentId: null,
    });
  });
});
