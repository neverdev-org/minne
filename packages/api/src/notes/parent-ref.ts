/**
 * Where a new or moved note goes, given optional `space` and `parent` references from a tool call.
 * Pure over injected lookups, so it is unit-tested without a DB.
 *
 * - `parent` is a note id: the note is looked up by id across spaces; its space is the target.
 *   A `space` that names a different space is an error (both named). Inaccessible spaces read as
 *   "not found" (existence is not revealed); viewers get a permission error.
 * - `parent` is a title path: resolved in `space`, else the fallback space (titles are unique per space only).
 * - no `parent`: just the space.
 */
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";

export type ParentRole = "owner" | "editor" | "viewer";

export interface PlacementSpace {
  id: string;
  name: string;
}

export interface ParentRefDeps {
  /** Note by id in any space (no access check), or null. */
  noteById(id: string): Promise<{ id: string; spaceId: string } | null>;
  /** The caller's role in the space, or null without access. */
  roleIn(spaceId: string): Promise<ParentRole | null>;
  /** Space by id. */
  spaceById(spaceId: string): Promise<PlacementSpace | null>;
  /** Resolve the caller's `space` argument; empty means the fallback (default space, or the note's own space for moves). */
  resolveSpace(ref: string | null): Promise<PlacementSpace>;
  /** Resolve a title path within a space (throws not found). */
  resolveTitlePath(spaceId: string, path: string): Promise<{ id: string }>;
}

export interface Placement {
  space: PlacementSpace;
  parentId: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolvePlacement(
  deps: ParentRefDeps,
  input: { space?: string | null; parent?: string | null },
): Promise<Placement> {
  const spaceRef = input.space?.trim() ? input.space.trim() : null;
  const parentRef = input.parent?.trim() ? input.parent.trim() : null;

  if (parentRef && UUID_RE.test(parentRef)) {
    const note = await deps.noteById(parentRef);
    const role = note ? await deps.roleIn(note.spaceId) : null;
    const parentSpace = note && role ? await deps.spaceById(note.spaceId) : null;
    if (!note || !role || !parentSpace) throw new NotFoundException(`Parent note ${parentRef} not found`);
    if (spaceRef) {
      const given = await deps.resolveSpace(spaceRef);
      if (given.id !== parentSpace.id) {
        throw new BadRequestException(
          `Parent note ${parentRef} is in space "${parentSpace.name}", not "${given.name}". ` +
            `Omit space (the parent's space is used) or pass space="${parentSpace.name}".`,
        );
      }
    }
    if (role === "viewer") {
      throw new ForbiddenException(
        `You can only read the space "${parentSpace.name}" that holds parent note ${parentRef}`,
      );
    }
    return { space: parentSpace, parentId: note.id };
  }

  const space = await deps.resolveSpace(spaceRef);
  const parentId = parentRef ? (await deps.resolveTitlePath(space.id, parentRef)).id : null;
  return { space, parentId };
}
