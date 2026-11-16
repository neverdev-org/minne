/**
 * Pure decision logic for moving a note (and its subtree) within or across
 * spaces. The service gathers the facts; this decides. No I/O, so every rule is
 * unit-tested without a database.
 */
export type SpaceRole = "owner" | "editor" | "viewer";

export interface MovePlanInput {
  note: { id: string; title: string; spaceId: string; parentId: string | null };
  targetSpaceId: string;
  /** The new parent (null = top level) and its ancestor chain including itself. */
  targetParent: { id: string; ancestorIds: string[] } | null;
  /** Every descendant of the note, any depth (empty for a leaf). */
  descendantIds: string[];
  /** Notes already under the target parent in the target space (the note itself excluded). */
  targetSiblings: { id: string; title: string }[];
  roles: { source: SpaceRole | null; target: SpaceRole | null };
  /** Notes in the source space, outside the subtree, that link to any moved note. */
  incomingLinksFromSource: number;
  /** User ids who can see each space (owner + members). */
  members: { source: string[]; target: string[] };
}

export interface MovePlan {
  crossSpace: boolean;
  /** Ids whose rows change (space and/or parent); always the same ids, never new ones. */
  moved: string[];
  collisions: { title: string; siblingId: string }[];
  warnings: string[];
}

export type MoveErrorCode = "forbidden" | "self_parent" | "cycle";

export class MoveError extends Error {
  constructor(
    public readonly code: MoveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MoveError";
  }
}

const canEdit = (role: SpaceRole | null): boolean => role === "owner" || role === "editor";

export function planMove(input: MovePlanInput): MovePlan {
  const { note, targetParent } = input;
  const crossSpace = input.targetSpaceId !== note.spaceId;

  if (!canEdit(input.roles.source)) throw new MoveError("forbidden", "You can only read the note's space");
  if (crossSpace && !canEdit(input.roles.target))
    throw new MoveError("forbidden", "You can only read the target space");

  if (targetParent) {
    if (targetParent.id === note.id) throw new MoveError("self_parent", "A note cannot be its own parent");
    if (targetParent.ancestorIds.includes(note.id) || input.descendantIds.includes(targetParent.id)) {
      throw new MoveError("cycle", "A note cannot be moved under one of its own pages");
    }
  }

  // Across spaces the whole subtree changes space; within a space only the root
  // changes parent, its descendants keep theirs.
  const moved = crossSpace ? [note.id, ...input.descendantIds] : [note.id];

  // Only the root gets new siblings, so only its title can collide.
  const title = note.title.trim().toLowerCase();
  const collisions = input.targetSiblings
    .filter((s) => s.id !== note.id && s.title.trim().toLowerCase() === title)
    .map((s) => ({ title: s.title, siblingId: s.id }));

  const warnings: string[] = [];
  if (crossSpace && input.incomingLinksFromSource > 0 && !sameMembers(input.members.source, input.members.target)) {
    const n = input.incomingLinksFromSource;
    warnings.push(
      `${n} note${n === 1 ? "" : "s"} in the source space link${n === 1 ? "s" : ""} to what you are moving; ` +
        "the target space is shared with different people, so those links now point outside their readers' reach.",
    );
  }

  return { crossSpace, moved, collisions, warnings };
}

function sameMembers(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const id of sa) if (!sb.has(id)) return false;
  return true;
}
